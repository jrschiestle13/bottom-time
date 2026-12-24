import type { Readings } from "./source";

/** A longer silence than this is a gap, and nothing is made up to fill it. */
const GAP_SECONDS = 120;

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

/** Minutes and seconds into the dive: "7:05", "112:30". */
export function formatMoment(seconds: number): string {
  const whole = Math.round(seconds);
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, "0")}`;
}
