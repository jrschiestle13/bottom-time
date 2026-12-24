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
