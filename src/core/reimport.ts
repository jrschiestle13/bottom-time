import type { SavedDive } from "./backup";
import type { DiveFields } from "./dive";
import { answersOf } from "./match";
import { type Found, type Source, type StoredDive, same, sourceName } from "./source";

// What a file means for the dives that are in the log already.

const AGAIN = " again ";

/** Tells dives with the same key apart, by their order in the file. */
export const countedKey = (key: string, count: number) =>
  count > 1 ? `${key}${AGAIN}${count}` : key;
export const withoutCount = (key: string) => key.split(AGAIN)[0] ?? key;

/** The import of the same dive. "Unsure" if it could be any of several, or of none. */
export type Match =
  | {
      before: Source;
      isCurrent: boolean;
      /** Only the time says that it is the same dive, or it may as well be another one of that day. */
      isDoubtful: boolean;
      lacksSome: boolean;
    }
  | "unsure";

/**
 * Finds the import in the log for each dive in the files. By a key that says only when an SSI dive was, just if that
 * leaves no doubt, because dives at the same time share one, and what was typed would end up with another dive.
 */
export function matchImports<T extends Found>(files: T[], imports: Source[]): Map<T, Match> {
  const matches = new Map<T, Match>();
  const free = new Set(imports);
  const match = (found: T, before: Source) => {
    const { key, fields } = found.source;
    const known = traits(fields);
    const isAlike = known ? known === traits(before.fields) : same(before.fields, fields);
    matches.set(found, {
      before,
      isCurrent: before.key === key && same(before.fields, fields),
      isDoubtful: isByTime(before) && !isAlike,
      lacksSome: lacks(before.fields, fields),
    });
    free.delete(before);
  };
  const byKey = new Map(imports.map((one) => [sourceName(one), one]));
  for (const found of files) {
    const before = byKey.get(sourceName(found.source));
    if (before && (!isByTime(before) || same(before.fields, found.source.fields)))
      match(found, before);
  }

  const left = files.filter((found) => found.source.kind === "ssi" && !matches.has(found));
  const olds = [...free].filter(isByTime);
  const oldsAt = groupBy(olds, ({ key }) => withoutCount(key));
  const leftAt = groupBy(left, ({ source, formerKey }) => withoutCount(formerKey ?? source.key));
  for (const [time, group] of leftAt) {
    const there = oldsAt.get(time) ?? [];
    const [found, ...rivals] = group;
    const [before, ...others] = there;
    if (!found || !before) continue;
    if (rivals.length === 0 && others.length === 0) {
      match(found, before);
      continue;
    }
    const oldsBy = groupBy(there, ({ fields }) => traits(fields));
    for (const [known, alike] of groupBy(group, ({ source }) => traits(source.fields))) {
      const [found, rival] = alike;
      const [before, other] = oldsBy.get(known) ?? [];
      if (known && found && !rival && before && !other) match(found, before);
    }
  }

  // The time of either may have been corrected since, so a dive like it on the same day may be the one.
  const dayOf = ({ date, ...fields }: DiveFields) => date && `${date} ${traits(fields)}`;
  const rivalsOf = groupBy(
    left.filter((found) => !matches.has(found)),
    ({ source }) => dayOf(source.fields),
  );
  for (const [found, known] of [...matches]) {
    if (known === "unsure" || !isByTime(known.before) || !left.includes(found)) continue;
    const day = dayOf(found.source.fields);
    const rivals = (day && rivalsOf.get(day)) || [];
    if (rivals.length === 0) continue;
    matches.set(found, { ...known, isDoubtful: true });
    for (const rival of rivals) matches.set(rival, "unsure");
  }

  // An import that is still left may be any of the other dives, since even a date can be corrected in SSI.
  if (olds.some((one) => free.has(one))) {
    for (const found of left) if (!matches.has(found)) matches.set(found, "unsure");
  }
  return matches;
}

/** Whether its key says when the dive was, for want of SSI's id. Only those have a space in them. */
export const isByTime = ({ kind, key }: Pick<Source, "kind" | "key">) =>
  kind === "ssi" && key.includes(" ");

/** What tells dives at the same time apart, if anything is known. */
function traits({ siteName, maxDepthMeters, durationSeconds }: DiveFields): string | undefined {
  const known = [siteName, maxDepthMeters, durationSeconds];
  return known.some((one) => one !== undefined) ? JSON.stringify(known) : undefined;
}

function groupBy<T, Key>(all: T[], keyOf: (one: T) => Key): Map<Key, T[]> {
  const groups = new Map<Key, T[]>();
  for (const one of all) {
    const key = keyOf(one);
    const group = groups.get(key);
    if (group) group.push(one);
    else groups.set(key, [one]);
  }
  return groups;
}

/** Whether something in `before`, at any depth, has nothing in its place now. */
export function lacks(before: unknown, now: unknown): boolean {
  if (typeof before !== "object" || !before) return now === undefined;
  if (typeof now !== "object" || !now) return true;
  const after = now as Record<string, unknown>;
  return Object.entries(before).some(([key, value]) => lacks(value, after[key]));
}

/**
 * The dives of a backup that count as being in the log only because another import has their key. Without SSI's id it says
 * only when a dive was, so that can be a different one. Not added by themselves, since it can also be another reading of
 * the same dive, which must not end up in the log twice.
 */
export function maybeMissing(dives: SavedDive[], log: StoredDive[]): SavedDive[] {
  const backedUp = new Set(dives.flatMap(({ id, sources }) => (sources.some(isByTime) ? id : [])));
  const here = new Set<string>();
  const holders = new Map<string, { source: Source; isBackedUp: boolean }>();
  for (const dive of log) {
    const { ids } = answersOf(dive);
    for (const id of ids) here.add(id);
    const isBackedUp = [...ids].some((id) => backedUp.has(id));
    for (const source of dive.sources) holders.set(sourceName(source), { source, isBackedUp });
  }
  // If the other one had such an import of its own in the backup, they were two dives, however alike.
  const isTaken = (one: Source) => {
    const holder = holders.get(sourceName(one));
    return isByTime(one) && (holder?.isBackedUp || !same(holder?.source.fields, one.fields));
  };
  return dives.filter(({ id, sources }) => !here.has(id) && sources.some(isTaken));
}
