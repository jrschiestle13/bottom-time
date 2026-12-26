import { formatDate } from "./dates";
import type { Dive } from "./dive";

/**
 * Oldest first. A partial date counts as the start of its year or month, and dives without a date come
 * before everything, since those are usually the old ones. Otherwise the order they were added in.
 */
export function oldestFirst(dives: Dive[]): Dive[] {
  const when = ({ date = "", entryTime = "" }: Dive) => `${date.padEnd(10)}${entryTime}`;
  return dives.toSorted((a, b) => (when(a) < when(b) ? -1 : when(a) > when(b) ? 1 : 0));
}

/** The name to file a dive under: its area, or else its country. */
export const placeOf = ({ place, country }: Dive) => place ?? country;

/** The places dived, most recent first. Expects dives oldest first. */
export const placesOf = (dives: Dive[], nameOf = placeOf): string[] => [
  ...new Set(
    dives
      .toReversed()
      .map(nameOf)
      .filter((place) => place !== undefined),
  ),
];

/** For comparing words as typed: no accents, no capitals. */
export const plain = (text: string) =>
  text
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase();

/** Dives that mention every word, anywhere. */
export function search(dives: Dive[], query: string, nameOf = placeOf): Dive[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return dives;
  return dives.filter((dive) => {
    const { siteName, place, country, date, notes, guide, diveCenter, suit, purpose, course } =
      dive;
    const text = plain(
      [
        siteName,
        nameOf(dive),
        place,
        country,
        date,
        date && formatDate(date, "long"),
        notes,
        guide,
        diveCenter,
        suit,
        purpose === "training" ? purpose : undefined,
        course,
        ...(dive.buddies ?? []),
        ...(dive.wildlife ?? []).map(({ name }) => name),
      ].join(" "),
    );
    return words.every((word) => text.includes(word));
  });
}

export interface Totals {
  durationSeconds: number | undefined;
  /** How many dives the time is known for. */
  timed: number;
  maxDepthMeters: number | undefined;
  countries: number;
}

export function totalsOf(dives: Dive[]): Totals {
  const known = <T>(values: (T | undefined)[]) => values.filter((value) => value !== undefined);
  const times = known(dives.map((dive) => dive.durationSeconds));
  const depths = known(dives.map((dive) => dive.maxDepthMeters));
  return {
    durationSeconds: times.length ? times.reduce((sum, time) => sum + time, 0) : undefined,
    timed: times.length,
    maxDepthMeters: depths.length ? Math.max(...depths) : undefined,
    countries: new Set(known(dives.map((dive) => dive.country)).map(plain)).size,
  };
}
