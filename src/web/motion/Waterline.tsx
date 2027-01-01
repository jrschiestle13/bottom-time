import { type RefObject, useEffect, useRef } from "react";
import { Ripples } from "./ripples";
import { play } from "./stage";
import "./Waterline.css";

/** How near the surface a pointer stirs it, in pixels. */
const REACH = 90;

/**
 * Makes the top of the columns in a box swell, and ripple when touched. It lies over them: a wave is water
 * above the line, and a trough is the page showing below it.
 */
export function Waterline({ columns }: { columns: RefObject<HTMLElement | null> }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const [drawn, box] = [canvas.current, columns.current];
    if (!drawn || !box) return;
    const ripples = new Ripples();
    let [width, height] = [0, 0];
    const stop = play(drawn, {
      resize(...size) {
        [width, height] = size;
        ripples.resize(width);
      },
      step: (seconds) => ripples.step(seconds),
      draw(pen, colour) {
        const line = height / 2;
        const surface = (x: number) => line + Math.max(1 - line, Math.min(line - 1, ripples.at(x)));
        const { left } = box.getBoundingClientRect();
        for (const column of box.children) {
          if (!column.querySelector(".water-column")) continue;
          const spot = column.getBoundingClientRect();
          const [from, to] = [Math.max(0, spot.left - left), Math.min(width, spot.right - left)];
          if (to <= from) continue;
          const fill = (name: string, edge: number, limit: (...heights: number[]) => number) => {
            pen.beginPath();
            pen.moveTo(from, edge);
            for (let x = from; x < to; x += 4) pen.lineTo(x, limit(edge, surface(x)));
            pen.lineTo(to, limit(edge, surface(to)));
            pen.lineTo(to, edge);
            pen.fillStyle = colour(name);
            pen.fill();
          };
          // One pixel over the line, which would show between the wave and the water under it.
          fill("--depth-0", line + 1, Math.min);
          fill("--bg", line, Math.max);
        }
      },
    });
    let last: { x: number; y: number } | undefined;
    const stir = ({ clientX, clientY }: PointerEvent) => {
      const { left, top } = box.getBoundingClientRect();
      const now = { x: clientX - left, y: clientY - top };
      const moved = last ? Math.hypot(now.x - last.x, now.y - last.y) : 20;
      if (now.y < REACH) ripples.touch(now.x, Math.min(2, moved * 0.08));
      last = now;
    };
    const leave = () => {
      last = undefined;
    };
    box.addEventListener("pointermove", stir);
    box.addEventListener("pointerdown", stir);
    box.addEventListener("pointerleave", leave);
    return () => {
      stop();
      box.removeEventListener("pointermove", stir);
      box.removeEventListener("pointerdown", stir);
      box.removeEventListener("pointerleave", leave);
    };
  }, [columns]);

  return <canvas ref={canvas} className="waterline" />;
}
