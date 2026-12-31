import type { Dive } from "./dive";
import { dayOf, SHORT_DIVE, startOf } from "./match";
import type { Photo } from "./photos";
import { valueAt } from "./profile";
import type { Readings, Source } from "./source";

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

interface Found {
  dive: Dive;
  /** Seconds before or after the dive. Infinite if only the day is known. */
  away: number;
}

/**
 * Finds the dive during which a photo was taken, or shortly before or after. A dive without a time gets those of its
 * day if it is the only one then.
 */
export function finderIn(dives: Dive[]): (takenAt: string) => Found | undefined {
  const spans = spansOf(dives);
  /** The only dive of a day, or nothing for a day with more. */
  const alone = new Map<number | undefined, Dive | undefined>();
  for (const dive of dives) alone.set(dayOf(dive), alone.has(dayOf(dive)) ? undefined : dive);
  return (takenAt) => {
    const time = secondsOf(takenAt);
    let nearest: Found | undefined;
    for (const { dive, start, end } of spans) {
      const away = Math.max(start - time, time - end, 0);
      if (away <= AROUND && (!nearest || away < nearest.away)) nearest = { dive, away };
    }
    if (nearest) return nearest;
    const only = alone.get(Math.floor(time / (24 * HOUR)));
    return only && startOf(only) === undefined
      ? { dive: only, away: Number.POSITIVE_INFINITY }
      : undefined;
  };
}

/** How well a typed time fits another zone for it to be a correction of that. In seconds. */
const CLOSE = 5 * 60;
/** The key of an import from Suunto ends with the moment the dive started, in UTC. */
const SECONDS_IN_KEY = /@.+:(\d\d(?:\.\d+)?)Z$/;

/**
 * When the readings of an import began, by the clock at the dive site, to the second. A time typed for the dive only
 * corrects the zone the watch was on, so if it is about whole or half hours away. Otherwise the watch knows better.
 */
function startOfReadings(dive: Dive, { key, fields }: Source): number | undefined {
  const [shown, read] = [startOf(dive), startOf(fields)];
  if (shown === undefined || read === undefined) return undefined;
  const zones = Math.round((shown - read) / (HOUR / 2)) * (HOUR / 2);
  const isZone = Math.abs(shown - read - zones) <= CLOSE;
  return read + (isZone ? zones : 0) + Number(SECONDS_IN_KEY.exec(key)?.[1] ?? 0);
}

/** A photo taken during a dive. */
export interface Placed {
  photo: Photo;
  /** Since the readings began. */
  second: number;
  /** Not known until the readings are there. */
  depthMeters?: number;
}

/**
 * The photos taken while a dive was read by an import, and how deep that was. Not those from before or after it, or from
 * a gap in the readings. Until there are readings, those that will probably be among them.
 */
export function photosDuring(
  dive: Dive,
  source: Source,
  photos: Photo[],
  depth: Readings | undefined,
): Placed[] {
  const start = startOfReadings(dive, source);
  if (start === undefined) return [];
  return photos.flatMap((photo) => {
    if (!photo.takenAt) return [];
    const second = secondsOf(photo.takenAt) - start;
    if (!depth) {
      const isDuring = second >= 0 && second <= (source.fields.durationSeconds ?? 0);
      return isDuring ? { photo, second } : [];
    }
    const depthMeters = valueAt(depth, second);
    return depthMeters === undefined ? [] : { photo, second, depthMeters };
  });
}

/** How far a clock on the time of another zone can be off. Most zones are whole hours apart. */
const SHIFTS = [1, 0.5].flatMap((first) =>
  Array.from({ length: 14 }, (_, index) => first + index).flatMap((hours) => [hours, -hours]),
);

/**
 * How many hours to add to the camera's clock, which often stays on the time at home, to have clearly more photos fit
 * a dive. Nothing if the clock seems right.
 */
export function likelyShift(times: string[], dives: Dive[]): number | undefined {
  const find = finderIn(dives);
  // A dive of which only the day is known takes any photo of it, so it says nothing about the clock.
  const isTimed = (found: Found) => Number.isFinite(found.away);
  const open = times.filter((time) => {
    const found = find(time);
    return !found || isTimed(found);
  });
  const tryOut = (hours: number) => {
    const found = open.flatMap((time) => find(shift(time, hours)) ?? []).filter(isTimed);
    // During a dive says more than beside one.
    const during = found.filter(({ away }) => away === 0).length;
    return { hours, count: found.length, score: found.length + during };
  };
  const placed = (hours: number) => times.filter((time) => find(shift(time, hours))).length;
  const now = tryOut(0);
  const best = SHIFTS.map(tryOut).reduce((a, b) => (b.score > a.score ? b : a), now);
  // One photo more can be chance.
  const isClear = best.count > open.length / 2 && best.count >= now.count + 2;
  // It moves those on a dive without a time too, and mustn't take away more than it brings.
  return isClear && placed(best.hours) >= placed(0) ? best.hours : undefined;
}
