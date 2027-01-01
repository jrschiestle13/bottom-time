import { type RefObject, useEffect, useRef } from "react";
import { Ripples } from "./ripples";
import { play } from "./stage";
import "./Waterline.css";

/** How near the surface a pointer stirs it, in pixels. */
const REACH = 90;

/** A piece of surface. Pixels from the left of its box. */
export interface Surface {
  from: number;
  to: number;
  /** How deep the water under it is, where that isn't the same all along. */
  depthAt?: (x: number) => number;
}

/** The tops of the columns in a box. */
export function inColumns(box: HTMLElement, width: number): Surface[] {
  const { left } = box.getBoundingClientRect();
  const isPouring = box.classList.contains("columns-pouring");
  return [...box.children].flatMap((column) => {
    const water = column.querySelector(".water-column");
    if (!water?.clientHeight) return [];
    // It hasn't started to come down yet, so there is no surface either.
    if (isPouring && water.getAnimations()[0]?.effect?.getComputedTiming().progress === 0)
      return [];
    const spot = column.getBoundingClientRect();
    return { from: Math.max(0, spot.left - left), to: Math.min(width, spot.right - left) };
  });
}

interface Props {
  /** What the water is in. Touches are heard there. */
  box: RefObject<HTMLElement | null>;
  /** Finds the surfaces in it. Asked for every frame. */
  surfaces: (box: HTMLElement, width: number) => Surface[];
}

/**
 * Makes the top of the water in a box swell, and ripple when touched. It lies over the water: a wave is water
 * above the line, and a trough is the page showing below it.
 */
export function Waterline({ box: water, surfaces }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const [drawn, box] = [canvas.current, water.current];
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
        for (const { from, to, depthAt } of surfaces(box, width)) {
          if (to <= from) continue;
          const surface = (x: number) => {
            // No higher or lower than the water is deep, so that it ends gently on a slope.
            const most = Math.min(line - 1, depthAt?.(x) ?? line);
            return line + Math.max(-most, Math.min(most, ripples.at(x)));
          };
          const fill = (
            name: string,
            edge: number,
            limit: (edge: number, height: number) => number,
          ) => {
            pen.beginPath();
            pen.moveTo(from, edge);
            for (let x = from; x < to; x += 4) pen.lineTo(x, limit(edge, surface(x)));
            pen.lineTo(to, limit(edge, surface(to)));
            pen.lineTo(to, edge);
            pen.fillStyle = colour(name);
            pen.fill();
          };
          // Together they cover the one pixel of the line itself.
          fill("--air", line, (_, height) => Math.max(line + 1, height));
          fill("--depth-0", line + 1, Math.min);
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
  }, [water, surfaces]);

  return <canvas ref={canvas} className="waterline" />;
}
