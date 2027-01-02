import { BANDS } from "../../core/profile";
import type { Scene } from "./stage";

/** The seconds all of it takes. */
const LENGTH = 1.15;
/** How tall the water is, in windows, whatever the depth. More than one, so that it covers the page for a moment. */
const TALL = 1.5;
/** How far the waves on top reach up and down, in pixels. */
const WAVES = 10;

/** The first band that is dark enough for light words. */
const DEEP = 3;

export interface Dip {
  depthMeters: number;
  /** Down into a dive, or up out of it. */
  isDown: boolean;
  /** Starts under water, for when the other page is gone already. */
  isHalfway: boolean;
  write: (meters: number) => string;
  /** Called once, when the water covers the whole window. The page behind it changes then. */
  onCovered: () => void;
  onDone: () => void;
}

/** Where the top of the water is at a part of the way down, in windows from the top of this one. */
export const surfaceAt = (part: number) => {
  const gentle = (1 - Math.cos(part * Math.PI)) / 2;
  return 1 - gentle * (1 + TALL);
};

/** Water as deep as the dive that moves through the window, as if it were the window that dives. */
export function dipScene({ depthMeters, isDown, isHalfway, ...dip }: Dip): Scene {
  let [width, height] = [0, 0];
  /** How far down it is, from 0 to 1. */
  let part = isHalfway ? 0.5 : isDown ? 0 : 1;
  let time = 0;
  let wasCovered = false;
  let isDone = false;
  return {
    resize(...size) {
      [width, height] = size;
    },
    step(seconds) {
      if (isDone) return;
      time += seconds;
      part = Math.max(0, Math.min(1, part + ((isDown ? 1 : -1) * seconds) / LENGTH));
      const top = surfaceAt(part) * height;
      if (!wasCovered && top < -WAVES && top + TALL * height > height) {
        wasCovered = true;
        dip.onCovered();
      }
      if (part === (isDown ? 1 : 0)) {
        isDone = true;
        dip.onDone();
      }
    },
    isEmpty: () => isDone,
    draw(pen, colour) {
      const top = surfaceAt(part) * height;
      const bottom = top + TALL * height;
      const meter = (TALL * height) / depthMeters;
      const wave = (x: number) =>
        top + Math.sin(x * 0.012 + time * 3) * 6 + Math.sin(x * 0.027 - time * 4) * 3;
      pen.beginPath();
      for (let x = 0; x < width + 6; x += 6) pen.lineTo(x, wave(x));
      pen.lineTo(width, bottom);
      pen.lineTo(0, bottom);
      pen.clip();
      for (const [band, from] of BANDS.entries()) {
        if (from >= depthMeters) break;
        // The waves are water of the first band.
        const start = band === 0 ? top - WAVES : top + from * meter;
        pen.fillStyle = colour(`--depth-${band}`);
        pen.fillRect(0, start, width, bottom - start);
      }
      // The depth in the middle of the window.
      const here = Math.max(0, Math.min(depthMeters, (height / 2 - top) / meter));
      pen.font = `600 ${colour("font-size")} ${colour("--font")}`;
      pen.letterSpacing = colour("--track-tight");
      pen.textBaseline = "middle";
      const [left, words] = [Number.parseFloat(colour("--gutter")), dip.write(here)];
      const deep = top + (BANDS[DEEP] ?? 0) * meter;
      for (const [ink, from, to] of [
        ["--on-shallow", top - WAVES, deep],
        ["--on-deep", deep, bottom],
      ] as const) {
        pen.save();
        pen.beginPath();
        pen.rect(0, from, width, to - from);
        pen.clip();
        pen.fillStyle = colour(ink);
        pen.fillText(words, left, height / 2);
        pen.restore();
      }
    },
  };
}

/**
 * Whether the way from this page to a dive goes through water. Others, such as the form of a dive, belong to the dive or
 * have bubbles instead.
 */
export const leadsToDives = (path: string) =>
  /^\/(dives|wildlife|photos|training(\/(?!new$)[^/]+)?)?$/.test(path);
