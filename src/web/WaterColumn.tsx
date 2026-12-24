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

/** A bar as long as its box is this deep. Deeper ones fill the box too. */
const SCALE_METERS = 36;

/** The same on its side, for a table row. */
export function WaterBar({ depth }: { depth: number }) {
  const scale = Math.max(SCALE_METERS, depth);
  return (
    <div
      className="water-bar"
      aria-hidden="true"
      style={{ "--depth": depth, "--scale": scale } as CSSProperties}
    />
  );
}
