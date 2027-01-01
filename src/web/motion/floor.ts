import { runsOf, valueAt } from "../../core/profile";
import type { Readings } from "../../core/source";

/** A piece of surface. Pixels from the left of its box. */
export interface Surface {
  from: number;
  to: number;
  /** How deep the water under it is, in pixels. */
  depthAt: (x: number) => number;
}

/** A depth profile, and the box it fills. */
export interface Shape {
  readings: Readings;
  /** The last second, at the right of the box. */
  end: number;
  /** The depth at the bottom of the box. */
  deepest: number;
}

/** How deep a profile is in pixels, at a distance from the left. 0 where there are no readings. */
export const floorOf =
  ({ readings, end, deepest }: Shape, width: number, height: number) =>
  (x: number) =>
    ((valueAt(readings, (x / width) * end) ?? 0) / deepest) * height;

/** Shorter than this part of the dive can't be seen. An odd file can have very many of them. */
const SHORTEST = 1 / 2000;

/** The stretches without a gap that are long enough to see. */
export const stretchesOf = ({ readings, end }: Shape) =>
  runsOf(readings).filter(
    (run) => (run.at(-1)?.[0] ?? 0) - (run[0]?.[0] ?? 0) > (end || 1) * SHORTEST,
  );

/** Finds the surfaces of a profile: one for each stretch. */
export function surfacesOf(shape: Shape): (width: number, height: number) => Surface[] {
  const end = shape.end || 1;
  const parts = stretchesOf(shape).map(
    (run) => [(run[0]?.[0] ?? 0) / end, (run.at(-1)?.[0] ?? 0) / end] as const,
  );
  return (width, height) => {
    const depthAt = floorOf(shape, width, height);
    return parts.map(([from, to]) => ({ from: from * width, to: to * width, depthAt }));
  };
}
