import type { Dive } from "./dive";
import { dayOf, SHORT_DIVE, startOf } from "./match";

/** Photos on the boat belong to the dive too. In seconds. */
const AROUND = 15 * 60;
const HOUR = 3600;

/** Seconds since 1970 by the clock of the camera, as `startOf` has them by the clock at the dive site. */
const secondsOf = (takenAt: string) => Date.parse(`${takenAt}Z`) / 1000;

/** The same time by a clock that many hours ahead. */
export const shift = (takenAt: string, hours: number): string =>
  new Date((secondsOf(takenAt) + hours * HOUR) * 1000).toISOString().slice(0, 19);

interface Span {
  dive: Dive;
  start: number;
  end: number;
}

/** When dives were, as far as that is known. */
const spansOf = (dives: Dive[]): Span[] =>
  dives.flatMap((dive) => {
    const start = startOf(dive);
    return start === undefined
      ? []
      : { dive, start, end: start + (dive.durationSeconds || SHORT_DIVE) };
  });

/** The dive that is nearest, and how many seconds before or after it that was. */
function nearestTo(time: number, spans: Span[]): { dive: Dive; away: number } | undefined {
  let nearest: { dive: Dive; away: number } | undefined;
  for (const { dive, start, end } of spans) {
    const away = Math.max(start - time, time - end, 0);
    if (away <= AROUND && (!nearest || away < nearest.away)) nearest = { dive, away };
  }
  return nearest;
}

/**
 * The dive during which a photo was taken, or shortly before or after. A dive without a time gets those of its day if
 * it is the only one then.
 */
export function diveAt(takenAt: string, dives: Dive[]): Dive | undefined {
  const time = secondsOf(takenAt);
  const nearest = nearestTo(time, spansOf(dives));
  if (nearest) return nearest.dive;
  const sameDay = dives.filter((dive) => dayOf(dive) === Math.floor(time / (24 * HOUR)));
  const [only] = sameDay;
  return sameDay.length === 1 && only && startOf(only) === undefined ? only : undefined;
}

/** How far a clock on the time of another zone can be off. Most zones are whole hours apart. */
const SHIFTS = [1, 0.5].flatMap((first) =>
  Array.from({ length: 14 }, (_, index) => first + index).flatMap((hours) => [hours, -hours]),
);

/**
 * How many hours to add to the camera's clock, which often stays on the time at home, to have clearly more photos taken
 * during a dive. Nothing if the clock seems right.
 */
export function likelyShift(times: string[], dives: Dive[]): number | undefined {
  const seconds = times.map(secondsOf);
  const spans = spansOf(dives);
  const tryOut = (hours: number) => {
    const found = seconds.flatMap((time) => nearestTo(time + hours * HOUR, spans) ?? []);
    // During a dive says more than beside one.
    const during = found.filter(({ away }) => away === 0).length;
    return { hours, count: found.length, score: found.length + during };
  };
  const now = tryOut(0);
  const best = SHIFTS.map(tryOut).reduce((a, b) => (b.score > a.score ? b : a), now);
  // One photo more can be chance.
  return best.count > times.length / 2 && best.count >= now.count + 2 ? best.hours : undefined;
}
