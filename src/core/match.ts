import { z } from "zod";
import { type DiveFields, FIELD_KEYS, type FieldKey, versionSchema } from "./dive";
import {
  type Combined,
  idSchema,
  isPosition,
  POSITION,
  type Source,
  type StoredDive,
  same,
  shownFields,
  type Typed,
  typedSchema,
} from "./source";

/** Used only where a dive has no length of its own. Most dives are longer. */
const SHORT_DIVE = 30 * 60;

/** More dives than anyone makes in a day. Comparing thousands with each other would freeze the page. */
const BUSIEST_DAY = 50;

/** Pairs that look like one dive logged twice, and that nobody has called different yet. */
export function likelyPairs(dives: StoredDive[]): [StoredDive, StoredDive][] {
  const days = new Map<number, { dive: StoredDive; shown: DiveFields }[]>();
  for (const dive of dives) {
    const shown = shownFields(dive.fields, dive.sources);
    const day = dayOf(shown);
    if (day === undefined) continue;
    const others = days.get(day);
    if (others) others.push({ dive, shown });
    else days.set(day, [{ dive, shown }]);
  }
  const pairs: [StoredDive, StoredDive][] = [];
  for (const [day, today] of days) {
    // The next day too, for a dive around midnight.
    const tomorrow = days.get(day + 1) ?? [];
    if (today.length + tomorrow.length > BUSIEST_DAY) continue;
    today.forEach((a, index) => {
      for (const b of [...today.slice(index + 1), ...tomorrow]) {
        if (!canBeSame(a.dive, b.dive)) continue;
        if (overlap(a.shown, b.shown) || similar(a.shown, b.shown)) pairs.push([a.dive, b.dive]);
      }
    });
  }
  return pairs;
}

/** Every other dive of that day that could be this one, likely or not. */
export function sameDay(dive: StoredDive, dives: StoredDive[]): StoredDive[] {
  const shown = shownFields(dive.fields, dive.sources);
  return dives.filter((other) => {
    if (other.id === dive.id || shareKind(dive, other)) return false;
    const theirs = shownFields(other.fields, other.sources);
    return (shown.date !== undefined && shown.date === theirs.date) || overlap(shown, theirs);
  });
}

/** One watch, or one SSI account, doesn't log the same dive twice. */
const shareKind = (a: StoredDive, b: StoredDive) =>
  a.sources.some(({ kind }) => b.sources.some((other) => other.kind === kind));

/** Every dive that is in this one, and every dive that one of those was said not to be. */
function answersOf({ id, fields }: Pick<StoredDive, "id" | "fields">): {
  ids: string[];
  differentFrom: string[];
} {
  const parts = (fields.combined ?? []).map(answersOf);
  return {
    ids: [id, ...parts.flatMap(({ ids }) => ids)],
    differentFrom: [
      ...(fields.differentFrom ?? []),
      ...parts.flatMap(({ differentFrom }) => differentFrom),
    ],
  };
}

function canBeSame(a: StoredDive, b: StoredDive) {
  const [one, two] = [answersOf(a), answersOf(b)];
  const turnedDown =
    one.differentFrom.some((id) => two.ids.includes(id)) ||
    two.differentFrom.some((id) => one.ids.includes(id));
  return !turnedDown && !shareKind(a, b);
}

type Shown = Pick<DiveFields, "date" | "entryTime" | "durationSeconds" | "maxDepthMeters">;

/** Days since 1970. A year or a month is not enough to go on. */
const dayOf = ({ date }: Shown) =>
  date?.length === 10 ? Date.parse(date) / 86_400_000 : undefined;

/** The start in seconds, by the clock at the dive site. That is all that SSI has. */
function startOf(dive: Shown): number | undefined {
  const day = dayOf(dive);
  if (day === undefined || !dive.entryTime) return undefined;
  const [hours = 0, minutes = 0] = dive.entryTime.split(":").map(Number);
  return ((day * 24 + hours) * 60 + minutes) * 60;
}

function overlap(a: Shown, b: Shown): boolean {
  const [startA, startB] = [startOf(a), startOf(b)];
  if (startA === undefined || startB === undefined) return false;
  return (
    startA < startB + (b.durationSeconds || SHORT_DIVE) &&
    startB < startA + (a.durationSeconds || SHORT_DIVE)
  );
}

/**
 * On the same day, about as deep and as long. This is for dives without a time, and for a clock that was
 * still set to home.
 */
function similar(a: Shown, b: Shown): boolean {
  if (a.date !== b.date) return false;
  const near = (x: number | undefined, y: number | undefined, least: number) =>
    x === undefined || y === undefined ? undefined : Math.abs(x - y) <= Math.max(least, x * 0.1);
  const checks = [
    near(a.maxDepthMeters, b.maxDepthMeters, 1.5),
    near(a.durationSeconds, b.durationSeconds, 5 * 60),
  ].filter((check) => check !== undefined);
  // With two different times, both have to agree.
  const enough = a.entryTime && b.entryTime ? 2 : 1;
  return checks.length >= enough && checks.every(Boolean);
}

/** What to save so that two dives become one, or one becomes two again. */
export const regroupSchema = z.strictObject({
  /** The dives as they are now. Nothing happens if one of them has changed. */
  from: z.array(z.strictObject({ id: idSchema, version: versionSchema })).min(1),
  /** What takes their place, with the ids of the imports that go with each. */
  to: z
    .array(z.strictObject({ id: idSchema, fields: typedSchema, sources: z.array(idSchema).max(5) }))
    .min(1),
});
export type Regroup = z.infer<typeof regroupSchema>;

const idsOf = (sources: Source[]) => sources.map(({ id }) => id);
const versionOf = ({ id, version }: StoredDive) => ({ id, version });

/** The dives as they are once that is saved. */
export function regroup(dives: StoredDive[], { from, to }: Regroup, version: number): StoredDive[] {
  const sources = dives
    .filter(({ id }) => from.some((old) => old.id === id))
    .flatMap((dive) => dive.sources);
  return to.map((dive) => ({
    ...dive,
    version,
    sources: sources.filter(({ id }) => dive.sources.includes(id)),
  }));
}

/** Whether somebody typed or emptied a field. A position counts as one, so that it is never half of each. */
const isEdited = (key: FieldKey, { cleared, ...typed }: Typed) =>
  (isPosition(key) ? POSITION : [key]).some(
    (one) => typed[one] !== undefined || cleared?.includes(one),
  );

/**
 * Makes one dive of two. What was typed for the first wins, then what was typed for the second, and then
 * what the imports say.
 */
export function combine(first: StoredDive, second: StoredDive): Regroup {
  const { combined = [], cleared = [], ...typed } = first.fields;
  const filled = FIELD_KEYS.filter(
    (key) => isEdited(key, second.fields) && !isEdited(key, first.fields),
  );
  const theirs = shownFields(second.fields, second.sources);
  const emptied = [...cleared, ...filled.filter((key) => theirs[key] === undefined)];

  const fields: Typed = {
    ...typed,
    ...Object.fromEntries(
      filled.filter((key) => theirs[key] !== undefined).map((key) => [key, theirs[key]]),
    ),
    ...(emptied.length > 0 && { cleared: emptied }),
    combined: [
      ...combined,
      { id: second.id, fields: second.fields, sources: idsOf(second.sources), filled },
    ],
  };
  return {
    from: [versionOf(first), versionOf(second)],
    to: [{ id: first.id, fields, sources: idsOf([...first.sources, ...second.sources]) }],
  };
}

/** Undoes that. What was changed since stays with the first dive. */
export function separate(dive: StoredDive, part: Combined): Regroup {
  const { combined = [], cleared = [], differentFrom = [], ...typed } = dive.fields;
  const [left, taken] = [false, true].map((isTheirs) =>
    dive.sources.filter(({ id }) => part.sources.includes(id) === isTheirs),
  );
  const theirs = shownFields(part.fields, taken ?? []);
  const isTheirs = (key: FieldKey) => part.filled.includes(key) && same(typed[key], theirs[key]);
  const rest = combined.filter(({ id }) => id !== part.id);
  const emptied = cleared.filter((key) => !isTheirs(key));

  const fields: Typed = {
    ...Object.fromEntries(
      FIELD_KEYS.filter((key) => typed[key] !== undefined && !isTheirs(key)).map((key) => [
        key,
        typed[key],
      ]),
    ),
    ...(emptied.length > 0 && { cleared: emptied }),
    differentFrom: [...new Set([...differentFrom, part.id])],
    ...(rest.length > 0 && { combined: rest }),
  };
  return {
    from: [versionOf(dive)],
    to: [
      { id: dive.id, fields, sources: idsOf(left ?? []) },
      { id: part.id, fields: part.fields, sources: part.sources },
    ],
  };
}
