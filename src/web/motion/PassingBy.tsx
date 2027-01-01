import { useEffect, useRef } from "react";
import { SMALL_FISH } from "./fish";
import "./PassingBy.css";
import { Chances, Crossing } from "./passing";
import { play } from "./stage";

interface Small {
  x: number;
  y: number;
  direction: 1 | -1;
  speed: number;
  stroke: number;
  size: number;
}

/** Small fish, and now and then something large, behind the whole page. */
export function PassingBy() {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (!canvas.current) return;
    const between = (from: number, to: number) => from + Math.random() * (to - from);
    const chances = new Chances();
    let [width, height] = [0, 0];
    let shape: Path2D;
    let large: Crossing | undefined;
    let small: Small[] = [];
    return play(canvas.current, {
      resize(...size) {
        [width, height] = size;
        shape = new Path2D(SMALL_FISH);
      },
      step(seconds) {
        const { visitor, hasFish } = chances.step(seconds);
        // The one before is long gone by then.
        if (visitor) large = new Crossing(visitor);
        if (hasFish) {
          const direction = Math.random() < 0.5 ? -1 : 1;
          const [start, middle] = [direction > 0 ? 0 : width, height * between(0.2, 0.8)];
          for (let count = Math.round(between(2, 4)); count > 0; count--)
            small.push({
              x: start - direction * between(20, 140),
              y: middle + between(-34, 34),
              direction,
              speed: between(44, 58),
              stroke: between(0, 9),
              size: between(1.3, 1.9),
            });
        }
        large?.step(seconds);
        if (large?.isOver) large = undefined;
        for (const fish of small) {
          fish.stroke += seconds * 9;
          fish.x += fish.direction * fish.speed * (1 + Math.sin(fish.stroke * 0.3) / 4) * seconds;
          fish.y += Math.sin(fish.stroke * 0.22) * 7 * seconds;
        }
        small = small.filter(({ x, direction }) => (direction > 0 ? x < width + 30 : x > -30));
      },
      isEmpty: () => !large && small.length === 0,
      draw(pen, colour) {
        pen.fillStyle = colour("--shade");
        pen.strokeStyle = colour("--shade");
        for (const { x, y, direction, stroke, size } of small) {
          pen.save();
          pen.translate(x, y);
          pen.scale(direction * size * (1 + Math.sin(stroke) * 0.06), size);
          pen.fill(shape);
          pen.restore();
        }
        large?.draw(pen, width, height);
      },
    });
  }, []);

  return <canvas ref={canvas} role="none" className="passing-by" />;
}
