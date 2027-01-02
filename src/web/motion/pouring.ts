import { type CSSProperties, useEffect, useState } from "react";
import "./pouring.css";

/** Long enough for the last column in a wide window to have come down. */
export const POURED_MS = 4000;

/** On the box around columns of water that come down from the surface. What has `sinks-along` comes down under them. */
export const POURING = "columns-pouring";

/** For a column: how many come before it, and how tall its water is in pixels. */
export const pouring = (turn: number, height: number) =>
  ({ "--turn": turn, "--drop": `${height}px` }) as CSSProperties;

/** Whether the columns of a page that was just opened are still coming down. */
export function useIsPouring(): boolean {
  const [isPouring, setIsPouring] = useState(true);
  useEffect(() => {
    const done = setTimeout(() => setIsPouring(false), POURED_MS);
    return () => clearTimeout(done);
  }, []);
  return isPouring;
}
