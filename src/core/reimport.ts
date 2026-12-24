import type { DiveFields } from "./dive";
import { type Found, type Source, same } from "./source";

// What a file means for the dives that are in the log already.

const AGAIN = " again ";

/** Tells dives with the same key apart, by their order in the file. */
export const countedKey = (key: string, count: number) =>
  count > 1 ? `${key}${AGAIN}${count}` : key;
const withoutCount = (key: string) => key.split(AGAIN)[0] ?? key;

/** The import of the same dive. "Unsure" if it could be any of several, or of none. */
export type Match = { before: Source; isCurrent: boolean; lacksSome: boolean } | "unsure";

/**
 * Finds the import in the log for each dive in the files. By the key that an earlier version of the app gave it only if
 * that leaves no doubt, because dives at the same time shared one, and what was typed would end up with another dive.
 */
export function matchImports<T extends Found>(files: T[], imports: Source[]): Map<T, Match> {
  const matches = new Map<T, Match>();
  const match = (found: T, before: Source) => {
    const { key, fields } = found.source;
    matches.set(found, {
      before,
      isCurrent: before.key === key && same(before.fields, fields),
      lacksSome: lacks(before.fields, fields),
    });
  };
  const byKey = new Map(imports.map((one) => [`${one.kind} ${one.key}`, one]));
  const free = new Set(imports);
  for (const found of files) {
    const before = byKey.get(`${found.source.kind} ${found.source.key}`);
    if (!before) continue;
    match(found, before);
    free.delete(before);
  }

  const groups = new Map<string, T[]>();
  for (const found of files) {
    if (!found.formerKey || matches.has(found)) continue;
    const key = withoutCount(found.formerKey);
    groups.set(key, [...(groups.get(key) ?? []), found]);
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
    let left = olds.length;
    for (const found of group) {
      const alike = olds.filter((one) => isAlike(one.fields, found.source.fields));
      const rivals = group.filter((one) => isAlike(one.source.fields, found.source.fields));
      const [before] = alike;
      if (!before || alike.length > 1 || rivals.length > 1) continue;
      match(found, before);
      left--;
    }
    if (left === 0) continue;
    for (const found of group) if (!matches.has(found)) matches.set(found, "unsure");
  }
  return matches;
}

/** Whether they agree on what tells dives apart. Knowing nothing is no agreement. */
function isAlike(a: DiveFields, b: DiveFields): boolean {
  const telling = (["siteName", "maxDepthMeters", "durationSeconds"] as const).filter(
    (key) => a[key] !== undefined || b[key] !== undefined,
  );
  return telling.length > 0 && telling.every((key) => a[key] === b[key]);
}

/** Whether something in `before`, at any depth, has nothing in its place now. */
export function lacks(before: unknown, now: unknown): boolean {
  if (typeof before !== "object" || !before) return now === undefined;
  if (typeof now !== "object" || !now) return true;
  const after = now as Record<string, unknown>;
  return Object.entries(before).some(([key, value]) => lacks(value, after[key]));
}
