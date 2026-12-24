import { z } from "zod";
import { type Dive, FIELD_KEYS, versionSchema } from "./dive";
import {
  type Combined,
  idSchema,
  importedFields,
  type Source,
  type StoredDive,
  shownFields,
  type Typed,
  typedSchema,
} from "./source";

/** Used only where a dive has no length of its own. Most dives are longer. */
const SHORT_DIVE = 30 * 60;

/** Pairs that look like one dive logged twice, and that nobody has called different yet. */
export function likelyPairs(dives: StoredDive[]): [StoredDive, StoredDive][] {
  const days = new Map<string, { dive: StoredDive; shown: ReturnType<typeof shownFields> }[]>();
  for (const dive of dives) {
    const shown = shownFields(dive.fields, dive.sources);
    // A year or a month is not enough to go on.
    if (shown.date?.length !== 10) continue;
    days.set(shown.date, [...(days.get(shown.date) ?? []), { dive, shown }]);
  }
  const pairs: [StoredDive, StoredDive][] = [];
  for (const day of days.values()) {
    day.forEach((a, index) => {
      for (const b of day.slice(index + 1)) {
        if (!canBeSame(a.dive, b.dive)) continue;
        if (overlap(a.shown, b.shown) || similar(a.shown, b.shown)) pairs.push([a.dive, b.dive]);
      }
    });
  }
  return pairs;
}

/** Every other dive of that day that could be this one, likely or not. */
export function sameDay(dive: StoredDive, dives: StoredDive[]): StoredDive[] {
  const { date } = shownFields(dive.fields, dive.sources);
  return dives.filter(
    (other) =>
      other.id !== dive.id &&
      date !== undefined &&
      shownFields(other.fields, other.sources).date === date &&
      !shareKind(dive, other),
  );
}

/** One watch, or one SSI account, doesn't log the same dive twice. */
const shareKind = (a: StoredDive, b: StoredDive) =>
  a.sources.some(({ kind }) => b.sources.some((other) => other.kind === kind));

function canBeSame(a: StoredDive, b: StoredDive) {
  if (a.fields.differentFrom?.includes(b.id) || b.fields.differentFrom?.includes(a.id))
    return false;
  return !shareKind(a, b);
}

type Shown = Pick<Dive, "entryTime" | "durationSeconds" | "maxDepthMeters">;

const secondsOf = (time: string) => {
  const [hours, minutes] = time.split(":").map(Number);
  return ((hours ?? 0) * 60 + (minutes ?? 0)) * 60;
};

/** Compares clocks at the dive site, which is all that SSI has. */
function overlap(a: Shown, b: Shown): boolean {
  if (!a.entryTime || !b.entryTime) return false;
  const [startA, startB] = [secondsOf(a.entryTime), secondsOf(b.entryTime)];
  return (
    startA < startB + (b.durationSeconds ?? SHORT_DIVE) &&
    startB < startA + (a.durationSeconds ?? SHORT_DIVE)
  );
}

/**
 * On the same day, about as deep and as long. This is for dives without a time, and for a clock that was
 * still set to home.
 */
function similar(a: Shown, b: Shown): boolean {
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

/** Makes one dive of two. What was typed for the first wins, and the second fills the gaps. */
export function combine(first: StoredDive, second: StoredDive): Regroup {
  const { combined: earlier = [], cleared = [], ...typed } = first.fields;
  const { combined: others = [], ...added } = second.fields;
  const { cleared: alsoCleared = [], differentFrom: _, ...values } = added;

  const imported = importedFields(first.sources);
  const isOpen = (key: (typeof FIELD_KEYS)[number]) =>
    typed[key] === undefined && imported[key] === undefined && !cleared.includes(key);
  const filled = FIELD_KEYS.filter((key) => values[key] !== undefined && isOpen(key));
  const emptied = alsoCleared.filter(isOpen);

  const fields: Typed = {
    ...typed,
    ...Object.fromEntries(filled.map((key) => [key, values[key]])),
    ...(cleared.length + emptied.length > 0 && { cleared: [...cleared, ...emptied] }),
    combined: [
      ...earlier,
      ...others,
      {
        id: second.id,
        fields: added,
        sources: idsOf(second.sources),
        filled: [...filled, ...emptied],
      },
    ],
  };
  return {
    from: [versionOf(first), versionOf(second)],
    to: [{ id: first.id, fields, sources: idsOf([...first.sources, ...second.sources]) }],
  };
}

/** Undoes that. What was changed since stays with the first dive. */
export function separate(dive: StoredDive, part: Combined): Regroup {
  const { combined = [], cleared: allCleared = [], ...typed } = dive.fields;
  // A field that was taken over without a value is one that had been emptied.
  const cleared = allCleared.filter(
    (key) => !part.filled.includes(key) || part.fields[key] !== undefined,
  );
  const rest = combined.filter(({ id }) => id !== part.id);
  const taken = part.filled.filter(
    (key) => JSON.stringify(typed[key]) === JSON.stringify(part.fields[key]),
  );
  const kept = Object.fromEntries(
    Object.entries(typed).filter(([key]) => !(taken as string[]).includes(key)),
  ) as Typed;
  const apart = [...new Set([...(kept.differentFrom ?? []), part.id])];
  return {
    from: [versionOf(dive)],
    to: [
      {
        id: dive.id,
        fields: {
          ...kept,
          ...(cleared.length > 0 && { cleared }),
          differentFrom: apart,
          ...(rest.length > 0 && { combined: rest }),
        },
        sources: idsOf(dive.sources).filter((id) => !part.sources.includes(id)),
      },
      { id: part.id, fields: part.fields, sources: part.sources },
    ],
  };
}
