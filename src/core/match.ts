import { z } from "zod";
import { type DiveFields, type DiveKey, FIELD_KEYS, versionSchema } from "./dive";
import {
  alsoDifferent,
  type Combined,
  idSchema,
  importedFields,
  isEmptyTank,
  isOneOf,
  POSITION,
  PURPOSE,
  type Source,
  type StoredDive,
  same,
  shownFields,
  TIME,
  type Typed,
  typedSchema,
} from "./source";

/** Used only where a dive has no length of its own. Most dives are longer. */
export const SHORT_DIVE = 30 * 60;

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
  const known = new Map<StoredDive, Answers>();
  const answers = (dive: StoredDive) => {
    const found = known.get(dive) ?? answersOf(dive);
    known.set(dive, found);
    return found;
  };
  const pairs: { pair: [StoredDive, StoredDive]; isSameTime: boolean }[] = [];
  /** Dives with one at the same time. Another that only looks alike is probably a different dive. */
  const met = new Set<StoredDive>();
  for (const [day, today] of days) {
    // The next day too, for a dive around midnight.
    const tomorrow = days.get(day + 1) ?? [];
    if (today.length + tomorrow.length > BUSIEST_DAY) continue;
    today.forEach((a, index) => {
      for (const b of [...today.slice(index + 1), ...tomorrow]) {
        const isSameTime = overlap(a.shown, b.shown);
        if (!isSameTime && !similar(a.shown, b.shown)) continue;
        if (shareKind(a.dive, b.dive) || isTurnedDown(answers(a.dive), answers(b.dive))) continue;
        pairs.push({ pair: [a.dive, b.dive], isSameTime });
        // One that was much deeper or longer could be another dive, by a clock that was wrong.
        if (isSameTime && agreements(a.shown, b.shown).every(Boolean)) met.add(a.dive).add(b.dive);
      }
    });
  }
  return pairs.flatMap(({ pair, isSameTime }) =>
    isSameTime || !pair.some((dive) => met.has(dive)) ? [pair] : [],
  );
}

/** Every other dive of that day that could be this one, likely or not. */
export function sameDay(dive: StoredDive, dives: StoredDive[]): StoredDive[] {
  const shown = shownFields(dive.fields, dive.sources);
  return dives.filter((other) => {
    if (other.id === dive.id || shareKind(dive, other)) return false;
    const theirs = shownFields(other.fields, other.sources);
    return (dayOf(shown) !== undefined && shown.date === theirs.date) || overlap(shown, theirs);
  });
}

/** One watch, or one SSI account, doesn't log the same dive twice. */
const shareKind = (a: StoredDive, b: StoredDive) =>
  a.sources.some(({ kind }) => b.sources.some((other) => other.kind === kind));

interface Answers {
  /** Every dive that is in this one. */
  ids: Set<string>;
  /** Every dive that one of those was said not to be. */
  differentFrom: Set<string>;
}

export function answersOf(
  { id, fields }: Pick<StoredDive, "id" | "fields">,
  into: Answers = { ids: new Set(), differentFrom: new Set() },
): Answers {
  into.ids.add(id);
  for (const other of fields.differentFrom ?? []) into.differentFrom.add(other);
  for (const part of fields.combined ?? []) answersOf(part, into);
  return into;
}

const isTurnedDown = (a: Answers, b: Answers) =>
  meet(a.differentFrom, b.ids) || meet(b.differentFrom, a.ids);

/** Without copying either, since this runs for every two dives of a day. */
function meet(a: Set<string>, b: Set<string>): boolean {
  const [few, many] = a.size < b.size ? [a, b] : [b, a];
  for (const id of few) if (many.has(id)) return true;
  return false;
}

type Shown = Pick<DiveFields, "date" | "entryTime" | "durationSeconds" | "maxDepthMeters">;

/** Days since 1970. A year or a month is not enough to go on. */
export const dayOf = ({ date }: Pick<DiveFields, "date">) =>
  date?.length === 10 ? Date.parse(date) / 86_400_000 : undefined;

/** The start in seconds, by the clock at the dive site. That is all that SSI has. */
export function startOf(dive: Shown): number | undefined {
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

/** Whether they are about as deep and as long, as far as both say. */
function agreements(a: Shown, b: Shown): boolean[] {
  const near = (x: number | undefined, y: number | undefined, least: number) =>
    x === undefined || y === undefined
      ? undefined
      : Math.abs(x - y) <= Math.max(least, 0.1 * Math.max(x, y));
  return [
    near(a.maxDepthMeters, b.maxDepthMeters, 1.5),
    near(a.durationSeconds, b.durationSeconds, 5 * 60),
  ].filter((check) => check !== undefined);
}

/**
 * On the same day, about as deep and as long. This is for dives without a time, and for a clock that was
 * still set to home.
 */
function similar(a: Shown, b: Shown): boolean {
  if (a.date !== b.date) return false;
  const checks = agreements(a, b);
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
    .min(1)
    .refine((dives) => new Set(dives.map(({ id }) => id)).size === dives.length),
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

type Half = Pick<StoredDive, "fields" | "sources">;

/**
 * The imports that fill the gaps in one dive's typed tanks when it is combined with others, such as the
 * watch's pressures for a size typed by hand. They don't fill what was removed, which `removedFromTanks`
 * remembers, and an import whose own dive's tanks were typed or cleared doesn't fill any.
 */
function tanksFor({ fields, sources }: Half, others: Half[]): string[] {
  if (!fields.tanks) return [];
  const withTanks = (from: Source[]) => idsOf(from.filter((source) => source.fields.tanks));
  const before = withTanks(sources).filter((id) => fields.tanksFrom?.includes(id));
  const untouched = others.filter(
    (other) => !other.fields.tanks && !other.fields.cleared?.includes("tanks"),
  );
  // Two dives can name one import after a backup was restored.
  return [...new Set([...before, ...untouched.flatMap((other) => withTanks(other.sources))])];
}

/** What a dive gives to another. Typed tanks go without what an import fills in, which stays with the import. */
const givenBy = (fields: Typed, sources: Source[]): DiveFields => ({
  ...shownFields(fields, sources),
  ...(fields.tanks && { tanks: fields.tanks }),
});

/**
 * Fills the gaps in what was typed for one dive with what was typed for another. Values
 * that belong together are taken together. Returns which fields that were.
 */
function fillGaps(into: Half, part: Half): { fields: Typed; filled: DiveKey[] } {
  const { cleared = [], ...typed } = into.fields;
  const theirs = givenBy(part.fields, part.sources);
  const own = shownFields(into.fields, into.sources);
  const groupOf = (key: DiveKey): readonly DiveKey[] => {
    if (isOneOf(POSITION, key)) return POSITION;
    if (isOneOf(PURPOSE, key)) return PURPOSE;
    // A time goes with either dive while they have the same date.
    if (isOneOf(TIME, key) && own.date !== theirs.date) return TIME;
    return [key];
  };
  const isEdited = (key: DiveKey, fields: Typed) =>
    groupOf(key).some((one) => fields[one] !== undefined || fields.cleared?.includes(one));
  const filled = FIELD_KEYS.filter(
    (key) => isEdited(key, part.fields) && !isEdited(key, into.fields),
  );
  const emptied = [...cleared, ...filled.filter((key) => theirs[key] === undefined)];
  // The rest of a group that was partly typed, so that an import of the other dive doesn't complete it.
  const completed = FIELD_KEYS.filter(
    (key) => groupOf(key).length > 1 && isEdited(key, into.fields) && !cleared.includes(key),
  );
  return {
    fields: {
      ...pick(own, completed),
      ...typed,
      ...pick(theirs, filled),
      ...(emptied.length > 0 && { cleared: emptied }),
    },
    filled,
  };
}

/** Only these fields, and only those with a value. */
const pick = (fields: DiveFields, keys: DiveKey[]): DiveFields =>
  Object.fromEntries(
    keys.filter((key) => fields[key] !== undefined).map((key) => [key, fields[key]]),
  );

/**
 * Makes one dive of two. What was typed for the first wins, then what was typed for the second, and then
 * what the imports say.
 */
export function combine(first: StoredDive, second: StoredDive): Regroup {
  const tanksFrom = first.fields.tanks ? tanksFor(first, [second]) : tanksFor(second, [first]);
  const { fields, filled } = fillGaps(first, second);
  // Goes with the tanks it is about.
  const { removedFromTanks } = filled.includes("tanks") ? second.fields : first.fields;
  const part = { id: second.id, fields: second.fields, sources: idsOf(second.sources), filled };
  return {
    from: [versionOf(first), versionOf(second)],
    to: [
      {
        id: first.id,
        fields: {
          ...fields,
          ...(tanksFrom.length > 0 && { tanksFrom }),
          ...(removedFromTanks && { removedFromTanks }),
          combined: [...(fields.combined ?? []), part],
        },
        sources: idsOf([...first.sources, ...second.sources]),
      },
    ],
  };
}

/**
 * Undoes that, for one of the parts in `dive`. What was changed since stays with the first dive. The other gets its old id back, or `id` if
 * a restored backup has brought another dive with that one.
 */
export function separate(dive: StoredDive, part: Combined, id = part.id): Regroup {
  const { combined = [], cleared = [], differentFrom = [], tanksFrom = [], ...typed } = dive.fields;
  const sourcesOf = (ids: string[]) => dive.sources.filter(({ id }) => ids.includes(id));
  // After a backup was restored, two parts can name one import. It goes with the last of them.
  // Not by its id, which two parts can share as well.
  const others = combined.filter((other) => other !== part);
  const leaving = dive.sources
    .filter(({ id }) => part.sources.includes(id))
    .filter(({ id }) => !others.some((other) => other.sources.includes(id)));
  const left = dive.sources.filter((source) => !leaving.includes(source));

  const theirs = givenBy(part.fields, sourcesOf(part.sources));
  // If half of what belongs together was changed since, neither half leaves.
  const leaves = (key: DiveKey) =>
    part.filled.includes(key) &&
    ([POSITION, TIME, PURPOSE].find((group) => isOneOf(group, key)) ?? [key])
      .filter((one) => part.filled.includes(one))
      .every((one) => same(typed[one], theirs[one])) &&
    (key !== "tanks" || same(typed.removedFromTanks, part.fields.removedFromTanks));
  const emptied = cleared.filter((key) => !leaves(key));
  let fields: Typed = {
    ...pick(
      typed,
      FIELD_KEYS.filter((key) => !leaves(key)),
    ),
    ...(emptied.length > 0 && { cleared: emptied }),
  };
  let nextTanksFrom = leaves("tanks") ? [] : tanksFrom.filter((id) => idsOf(left).includes(id));
  let removedFromTanks = leaves("tanks") ? undefined : typed.removedFromTanks;
  if (fields.tanks?.length && fields.tanks.every(isEmptyTank) && nextTanksFrom.length === 0) {
    // All that was typed was removed, and what filled them is gone.
    // Another part or an import may have some, now or later.
    if (others.length > 0 || importedFields(left).tanks) emptied.push("tanks");
    const { tanks: _, ...rest } = fields;
    fields = { ...rest, ...(emptied.length > 0 && { cleared: emptied }) };
    removedFromTanks = undefined;
  }
  // Another part may have something for the gaps this leaves.
  const gaps = part.filled.filter(leaves);
  const halves = others.map((other) => ({
    other,
    own: { fields: other.fields, sources: sourcesOf(other.sources) },
  }));
  const ofFirst = left.filter(({ id }) => !others.some((other) => other.sources.includes(id)));
  const remaining = halves.map(({ other, own }) => {
    const next = fillGaps({ fields, sources: left }, own);
    const filled = next.filled.filter((key) => gaps.includes(key));
    if (filled.includes("tanks")) {
      const rest = halves.map((half) => half.own).filter((half) => half !== own);
      nextTanksFrom = tanksFor(own, [{ fields: {}, sources: ofFirst }, ...rest]);
      removedFromTanks = other.fields.removedFromTanks;
    }
    const { cleared: nextCleared = [] } = next.fields;
    const nowCleared = nextCleared.filter((key) => emptied.includes(key) || gaps.includes(key));
    fields = {
      ...fields,
      ...pick(next.fields, filled),
      ...(nowCleared.length > 0 && { cleared: nowCleared }),
    };
    return { ...other, filled: [...new Set([...other.filled, ...filled])] };
  });
  return {
    from: [versionOf(dive)],
    to: [
      {
        id: dive.id,
        fields: {
          ...fields,
          differentFrom: alsoDifferent(differentFrom, id),
          ...(remaining.length > 0 && { combined: remaining }),
          ...(nextTanksFrom.length > 0 && { tanksFrom: nextTanksFrom }),
          ...(removedFromTanks && { removedFromTanks }),
        },
        sources: idsOf(left),
      },
      // An import that was in the log before a backup was restored isn't here.
      { id, fields: part.fields, sources: idsOf(leaving) },
    ],
  };
}
