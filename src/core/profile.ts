import type { Readings } from "./source";

/** A longer silence than this is a gap, and nothing is made up to fill it. */
export const GAP_SECONDS = 120;

/** The value at a moment, on a straight line between the readings around it. */
export function valueAt({ seconds, values }: Readings, moment: number): number | undefined {
  // The first reading at or after the moment.
  let [low, high] = [0, seconds.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((seconds[middle] ?? 0) < moment) low = middle + 1;
    else high = middle;
  }
  const [after, afterValue] = [seconds[low], values[low]];
  if (after === moment) return afterValue;
  const [before, beforeValue] = [seconds[low - 1], values[low - 1]];
  if (
    after === undefined ||
    afterValue === undefined ||
    before === undefined ||
    beforeValue === undefined ||
    after - before > GAP_SECONDS
  ) {
    return undefined;
  }
  return beforeValue + ((afterValue - beforeValue) * (moment - before)) / (after - before);
}

/** When the highest value was read. */
export function peakOf({ seconds, values }: Readings): number {
  let best = 0;
  values.forEach((value, index) => {
    if (value > (values[best] ?? 0)) best = index;
  });
  return seconds[best] ?? 0;
}

// Not Math.min(...values): a long dive has more readings than a function can take arguments.
export const lowest = (values: number[] = []) =>
  values.length > 0 ? values.reduce((a, b) => Math.min(a, b)) : undefined;
export const highest = (values: number[] = []) =>
  values.length > 0 ? values.reduce((a, b) => Math.max(a, b)) : undefined;

/** Runs of readings without a gap in them, for drawing. */
export function runsOf({ seconds, values }: Readings): [second: number, value: number][][] {
  const runs: [number, number][][] = [];
  seconds.forEach((second, index) => {
    const value = values[index];
    if (value === undefined) return;
    const before = seconds[index - 1];
    if (before === undefined || second - before > GAP_SECONDS) runs.push([]);
    runs.at(-1)?.push([second, value]);
  });
  return runs;
}

/** The middle of the longest stretch below a depth without a gap in it, if it is wide enough to write in. */
export function middleOfWater(readings: Readings, meters: number): number | undefined {
  let [from, to] = [0, 0];
  for (const run of runsOf(readings)) {
    let start: number | undefined;
    for (const [second, value] of run) {
      if (value <= meters) {
        start = undefined;
        continue;
      }
      start ??= second;
      if (second - start > to - from) [from, to] = [start, second];
    }
  }
  const end = readings.seconds.at(-1) ?? 0;
  return to - from > end * 0.15 ? (from + to) / 2 : undefined;
}

/** Whether there is anything to draw: a reading here and there makes no line. */
export const hasLine = (readings: Readings | undefined): boolean =>
  readings !== undefined &&
  runsOf(readings).some((run) => (run.at(-1)?.[0] ?? 0) > (run[0]?.[0] ?? 0));

/** Without what came after a moment. */
export function until(end: number, { seconds, values }: Readings): Readings {
  const after = seconds.findIndex((second) => second > end);
  const count = after < 0 ? seconds.length : after;
  return { seconds: seconds.slice(0, count), values: values.slice(0, count) };
}

/** The deepest reading in a stretch of the dive. */
export const deepestBetween = ({ seconds, values }: Readings, from: number, to: number) =>
  values.reduce((deepest, value, index) => {
    const second = seconds[index] ?? 0;
    return second >= from && second <= to ? Math.max(deepest, value) : deepest;
  }, 0);

/** Minutes and seconds into the dive: "7:05", "112:30". */
export function formatMoment(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}

/** Watches count no further than this. */
const MOST_NO_DECO = 99;

/** Rounded down, since there is never more of it than this. */
export function formatNoDeco(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return minutes > MOST_NO_DECO ? `over ${MOST_NO_DECO} min` : `${minutes} min`;
}

/** Where each depth band of docs/style.md starts, in metres. */
export const BANDS = [0, 5, 10, 16, 22, 28];

/** The band of a depth. One exactly on a boundary belongs to the shallower band. */
export const bandOf = (meters: number) =>
  Math.max(
    0,
    BANDS.findLastIndex((from) => meters > from),
  );
