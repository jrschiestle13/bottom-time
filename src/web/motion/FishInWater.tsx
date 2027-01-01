import { useEffect, useRef } from "react";
import type { Dive } from "../../core/dive";
import { runsOf } from "../../core/profile";
import type { Readings } from "../../core/source";
import { Passage, type Spot, waterOf } from "./fish";
import { floorOf } from "./floor";
import { drawKind, kindsIn } from "./kinds";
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
  /** What was seen on the dive, which is what can come by. */
  wildlife: Dive["wildlife"];
}

/** Half the height of a line of small text. */
const HALF_LINE = 10;

/**
 * Fish and other animals that cross the water of a depth profile, from one side to the other. Fills the box it is
 * in, and they shy from a pointer there.
 */
export function FishInWater({ readings, end, deepest, words, wildlife }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const box = canvas.current?.parentElement;
    if (!canvas.current || !box || end <= 0) return;
    const seen = kindsIn(wildlife);
    let passage: Passage | undefined;
    let edge: Path2D;
    let pointer: Spot | undefined;
    const stop = play(canvas.current, {
      resize(width, height) {
        const water = waterOf(
          width,
          floorOf({ readings, end, deepest }, width, height),
          words.flatMap(({ spot, meters }) =>
            spot === undefined
              ? []
              : { x: (spot / end) * width, y: (meters / deepest) * height - HALF_LINE },
          ),
        );
        passage = water && new Passage(water, seen);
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
      step: (seconds) => passage?.step(seconds, pointer),
      isEmpty: () => !passage?.groups.length,
      draw(pen, colour) {
        // They come and go behind the slopes.
        pen.clip(edge);
        pen.fillStyle = pen.strokeStyle = colour("--on-shallow");
        for (const { kind, x, y, speedY, facing, stroke, size } of passage?.groups.flat() ?? []) {
          const side = facing < 0 ? -1 : 1;
          pen.save();
          pen.translate(x, y);
          // A long one tilts less, or its tail would swing over the words.
          const most = kind.isRound ? 0 : Math.min(0.35, 16 / kind.long);
          pen.rotate(Math.max(-most, Math.min(most, speedY / 110)) * side);
          // Never so thin that it is gone in the middle of a turn.
          const turned = kind.isRound ? 1 : Math.max(0.25, Math.abs(facing));
          pen.scale(side * turned * size, size);
          drawKind(pen, kind, stroke);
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
  }, [readings, end, deepest, words, wildlife]);

  return <canvas ref={canvas} className="fish-in-water" />;
}
