import { useEffect, useRef } from "react";
import { runsOf, valueAt } from "../../core/profile";
import type { Readings } from "../../core/source";
import {
  ANGELFISH,
  type Fish,
  SMALL_FISH,
  type Spot,
  schoolIn,
  swim,
  type Water,
  waterOf,
} from "./fish";
import { play } from "./stage";
import "./FishInWater.css";

interface Props {
  /** The depth over the whole dive, which ends at `end`. */
  readings: Readings;
  end: number;
  /** The depth at the bottom of the box. */
  deepest: number;
  /** What is written on the water, by the moment and the depth just under its middle. */
  words: { spot: number | undefined; meters: number }[];
  /** Whether the large one is an angelfish. */
  hasAngelfish: boolean;
}

/** Half the height of a line of small text. */
const HALF_LINE = 10;

/** A few fish that live in the water of a depth profile. Fills the box it is in, and shies from a pointer there. */
export function FishInWater({ readings, end, deepest, words, hasAngelfish }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const box = canvas.current?.parentElement;
    if (!canvas.current || !box || end <= 0) return;
    let water: Water | undefined;
    let school: Fish[] = [];
    let edge: Path2D;
    let [small, large]: Path2D[] = [];
    let time = 0;
    let pointer: Spot | undefined;
    const stop = play(canvas.current, {
      resize(width, height) {
        water = waterOf(
          width,
          (x) => ((valueAt(readings, (x / width) * end) ?? 0) / deepest) * height,
          words.flatMap(({ spot, meters }) =>
            spot === undefined
              ? []
              : { x: (spot / end) * width, y: (meters / deepest) * height - HALF_LINE },
          ),
        );
        school = water ? schoolIn(water) : [];
        small = new Path2D(SMALL_FISH);
        large = hasAngelfish ? new Path2D(ANGELFISH) : small;
        edge = new Path2D();
        for (const run of runsOf(readings)) {
          const points = run.map(([second, depth]) => [
            (second / end) * width,
            (depth / deepest) * height,
          ]) as [number, number][];
          edge.moveTo(points[0]?.[0] ?? 0, 0);
          for (const point of points) edge.lineTo(...point);
          edge.lineTo(points.at(-1)?.[0] ?? 0, 0);
          edge.closePath();
        }
      },
      step(seconds) {
        time += seconds;
        if (water) swim(school, water, time, seconds, pointer);
      },
      draw(pen, colour) {
        if (!small || !large) return;
        pen.clip(edge);
        pen.fillStyle = colour("--on-shallow");
        for (const { x, y, speedY, facing, stroke, isLarge } of school) {
          const side = facing < 0 ? -1 : 1;
          const size = isLarge && !hasAngelfish ? 2.2 : 1.2;
          pen.save();
          pen.translate(x, y);
          pen.rotate(Math.max(-0.4, Math.min(0.4, speedY / 90)) * side);
          // Never so thin that it is gone in the middle of a turn.
          const width = side * Math.max(0.25, Math.abs(facing)) * (1 + Math.sin(stroke) * 0.06);
          pen.scale(width * size, size);
          pen.globalAlpha = isLarge ? 0.75 : 0.6;
          pen.fill(isLarge ? large : small);
          pen.restore();
        }
      },
    });
    const near = ({ clientX, clientY }: PointerEvent) => {
      const { left, top } = box.getBoundingClientRect();
      pointer = { x: clientX - left, y: clientY - top };
    };
    const gone = () => {
      pointer = undefined;
    };
    const events = [
      ["pointermove", near],
      ["pointerdown", near],
      ["pointerleave", gone],
      ["pointercancel", gone],
    ] as const;
    for (const [name, heard] of events) box.addEventListener(name, heard);
    return () => {
      stop();
      for (const [name, heard] of events) box.removeEventListener(name, heard);
    };
  }, [readings, end, deepest, words, hasAngelfish]);

  return <canvas ref={canvas} role="none" className="fish-in-water" />;
}
