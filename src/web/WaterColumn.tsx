import type { CSSProperties } from "react";
import "./WaterColumn.css";

interface Props {
  depth: number;
  pixelsPerMeter: number;
  /**
   * How deep the water on its left and right is, 0 for none. Together they are softened as one piece of water, only where
   * its outline turns. Left out where there is the edge of the window instead, and it stays square there.
   */
  beside?: [left?: number, right?: number];
}

/** The water on both sides of one of these dives, when each is a column. */
export function waterBeside(
  dives: { maxDepthMeters?: number | undefined }[],
  index: number,
): [left?: number, right?: number] {
  const waterAt = (at: number) => dives[at] && (dives[at].maxDepthMeters ?? 0);
  return [waterAt(index - 1), waterAt(index + 1)];
}

/** Water as deep as the dive went, in the depth bands of docs/style.md. */
export function WaterColumn({ depth, pixelsPerMeter, beside }: Props) {
  return (
    <div
      className="water-column"
      style={
        {
          "--depth": depth,
          "--meter": `${pixelsPerMeter}px`,
          // In whole pixels, so that its foot and the curves beside it end on the same line.
          "--height": `${Math.round(depth * pixelsPerMeter)}px`,
          "--left": beside?.[0],
          "--right": beside?.[1],
        } as CSSProperties
      }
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
