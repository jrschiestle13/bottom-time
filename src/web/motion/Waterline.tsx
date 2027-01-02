import { type RefObject, useEffect, useRef } from "react";
import type { Surface } from "./floor";
import { POURING } from "./pouring";
import { Ripples } from "./ripples";
import { play } from "./stage";
import "./Waterline.css";

/** How near the surface a pointer stirs it, in pixels. */
const REACH = 90;

/** The tops of the columns in a box. */
export function inColumns(box: HTMLElement, width: number, scale: number): Surface[] {
  const { left } = box.getBoundingClientRect();
  // To whole pixels of the canvas, or a seam shows where two of them meet.
  const snap = (x: number) => Math.round(x * scale) / scale;
  const isPouring = box.classList.contains(POURING);
  return [...box.children].flatMap((column) => {
    const water = column.querySelector(".water-column");
    if (!water?.clientHeight) return [];
    // It hasn't started to come down yet, so there is no surface either.
    if (isPouring && water.getAnimations()[0]?.effect?.getComputedTiming().progress === 0)
      return [];
    const spot = column.getBoundingClientRect();
    const { height } = water.getBoundingClientRect();
    return {
      from: Math.max(0, snap(spot.left - left)),
      to: Math.min(width, snap(spot.right - left)),
      depthAt: () => height,
    };
  });
}

interface Props {
  /** What the water is in. Touches are heard there. */
  box: RefObject<HTMLElement | null>;
  /** Finds the surfaces in it. Asked for every frame, with how many pixels of the canvas are as wide as one of these. */
  surfaces: (box: HTMLElement, width: number, scale: number) => Surface[];
}

/**
 * Makes the top of the water in a box swell, and ripple when touched. It lies over the water: a wave is water
 * above the line, and a trough is the page showing below it.
 */
export function Waterline({ box: place, surfaces }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const [drawn, box] = [canvas.current, place.current];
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
        // As the canvas has it. The window may have moved to a sharper screen since.
        const scale = pen.getTransform().a;
        for (const { from, to, depthAt } of surfaces(box, width, scale)) {
          if (to <= from) continue;
          const floor = (x: number) => line + Math.min(line, depthAt(x));
          // No higher or lower than the water is deep, so that it ends gently on a slope.
          const surface = (x: number) => {
            const most = Math.min(line - 1, depthAt(x));
            return line + Math.max(-most, Math.min(most, ripples.at(x)));
          };
          const points: number[] = [];
          for (let x = from; x < to; x += 4) points.push(x);
          points.push(to);
          const fill = (name: string, top: (x: number) => number, foot: (x: number) => number) => {
            pen.beginPath();
            for (const x of points) pen.lineTo(x, top(x));
            for (const x of points.toReversed()) pen.lineTo(x, foot(x));
            pen.fillStyle = colour(name);
            pen.fill();
          };
          // First the page where the surface is lower than the line, and a pixel more, so that no seam shows between them.
          // Then the water below the surface.
          const justUnder = (x: number) => Math.max(line, Math.min(floor(x), surface(x) + 1));
          fill("--air", () => line, justUnder);
          fill("--depth-0", surface, floor);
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
  }, [place, surfaces]);

  return <canvas ref={canvas} className="waterline" />;
}
