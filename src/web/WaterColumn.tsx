import type { CSSProperties } from "react";
import "./WaterColumn.css";

/** Water as deep as the dive went, in the depth bands of docs/style.md. */
export function WaterColumn({ depth, pixelsPerMeter }: { depth: number; pixelsPerMeter: number }) {
  return (
    <div
      className="water-column"
      style={{ "--depth": depth, "--meter": `${pixelsPerMeter}px` } as CSSProperties}
    />
  );
}

/** The same on its side, for a table row. As long as the box at SCALE metres. */
const SCALE = 36;

export function WaterBar({ depth }: { depth: number }) {
  const scale = Math.max(SCALE, depth);
  return (
    <div
      className="water-bar"
      aria-hidden="true"
      style={{ "--depth": depth, "--scale": scale } as CSSProperties}
    />
  );
}
