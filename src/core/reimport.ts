import type { DiveFields } from "./dive";
import { type Found, type Source, same, sourceName } from "./source";

// What a file means for the dives that are in the log already.

const AGAIN = " again ";

/** Tells dives with the same key apart, by their order in the file. */
export const countedKey = (key: string, count: number) =>
  count > 1 ? `${key}${AGAIN}${count}` : key;
const withoutCount = (key: string) => key.split(AGAIN)[0] ?? key;

/** The import of the same dive. "Unsure" if it could be any of several, or of none. */
export type Match =
  | {
      before: Source;
      isCurrent: boolean;
      /** Only the time says that it is the same dive, and what else is known differs. */
      isDoubtful: boolean;
      lacksSome: boolean;
    }
  | "unsure";

/**
 * Finds the import in the log for each dive in the files. By the key that an earlier version of the app gave it only if
 * that leaves no doubt, because dives at the same time shared one, and what was typed would end up with another dive.
 */
export function matchImports<T extends Found>(files: T[], imports: Source[]): Map<T, Match> {
  const matches = new Map<T, Match>();
  const free = new Set(imports);
  const match = (found: T, before: Source) => {
    const { kind, key, fields } = found.source;
    // SSI's key is the time if a dive has no id there.
    const isByTime = before.key !== key || (kind === "ssi" && !found.formerKey);
    matches.set(found, {
      before,
      isCurrent: before.key === key && same(before.fields, fields),
      isDoubtful: isByTime && traits(before.fields) !== traits(fields),
      lacksSome: lacks(before.fields, fields),
    });
    free.delete(before);
  };
  const byKey = new Map(imports.map((one) => [sourceName(one), one]));
  for (const found of files) {
    const before = byKey.get(sourceName(found.source));
    if (!before) continue;
    match(found, before);
  }

  const groups = new Map<string, T[]>();
  for (const found of files) {
    if (!found.formerKey || matches.has(found)) continue;
    const key = withoutCount(found.formerKey);
    const group = groups.get(key);
    if (group) group.push(found);
    else groups.set(key, [found]);
  }
  for (const [key, group] of groups) {
    const kind = group[0]?.source.kind;
    const olds = [...free].filter((one) => one.kind === kind && withoutCount(one.key) === key);
    const [only, ...others] = olds;
    if (!only) continue;
    if (group.length === 1 && others.length === 0) {
      for (const found of group) match(found, only);
      continue;
    }
    const oldsBy = byTraits(olds, ({ fields }) => fields);
    for (const [known, alike] of byTraits(group, ({ source }) => source.fields)) {
      const [found, rival] = alike;
      const [before, other] = oldsBy.get(known) ?? [];
      if (!found || rival || !before || other) continue;
      match(found, before);
    }
  }

  // What is left may be a dive that was corrected in SSI since, the time included.
  const days = new Set([...free].filter(isByDay).map(({ fields }) => fields.date));
  for (const found of files) {
    const { kind, fields } = found.source;
    if (kind === "ssi" && !matches.has(found) && days.has(fields.date))
      matches.set(found, "unsure");
  }
  return matches;
}

/** Whether its key came from when the dive was, and not from SSI's id. */
const isByDay = ({ kind, key }: Source) => kind === "ssi" && /^(\?|\d{4}-\d{2}-\d{2}) /.test(key);

/** What tells dives at the same time apart, if anything is known. */
function traits({ siteName, maxDepthMeters, durationSeconds }: DiveFields): string | undefined {
  const known = [siteName, maxDepthMeters, durationSeconds];
  return known.some((one) => one !== undefined) ? JSON.stringify(known) : undefined;
}

/** Without those that nothing is known of. */
function byTraits<T>(dives: T[], fieldsOf: (dive: T) => DiveFields): Map<string, T[]> {
  const groups = new Map<string, T[]>();
  for (const dive of dives) {
    const known = traits(fieldsOf(dive));
    if (known === undefined) continue;
    const group = groups.get(known);
    if (group) group.push(dive);
    else groups.set(known, [dive]);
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
