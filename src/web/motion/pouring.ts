import {
  type CSSProperties,
  type RefObject,
  type UIEvent,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { remembered } from "../trail";
import "./pouring.css";

/** Long enough for the last column in a wide window to have come down. */
const POURED_MS = 4000;

/** On the box around columns of water that come down from the surface. What has `sinks-along` comes down under them. */
export const POURING = "columns-pouring";

interface Options {
  /** How many columns there are. */
  count: number;
  /** Whether the last one is the first to be seen, if there isn't room for all. */
  isLastFirst?: boolean;
  /** Keeps whether they have come down already, for columns that can go and come back while the page is open. */
  hasPoured?: RefObject<boolean>;
}

/**
 * For a box of columns that scrolls sideways: lets them pour down when the page opens, one after the other, and finds them
 * as they were when coming back from a dive.
 */
export function useColumns<Box extends HTMLElement>({ count, isLastFirst, hasPoured }: Options) {
  const box = useRef<Box>(null);
  /** The first column in view while they pour down. Nothing once they have. */
  const [from, setFrom] = useState(hasPoured?.current ? undefined : 0);
  const [place] = useState(() => remembered<number>("columns"));
  /** Where they were when a dive was opened from here. */
  const [last] = useState(() => ({ left: place.get(), count }));

  useLayoutEffect(() => {
    const columns = box.current;
    if (!columns) return;
    const left = count === last.count ? last.left : undefined;
    columns.scrollLeft = left ?? (isLastFirst ? columns.scrollWidth : 0);
    setFrom((old) =>
      old === undefined
        ? old
        : Math.floor((columns.scrollLeft / (columns.scrollWidth || 1)) * count),
    );
  }, [count, last, isLastFirst]);
  // Only when the page opens.
  useEffect(() => {
    if (hasPoured) hasPoured.current = true;
    const done = setTimeout(() => setFrom(undefined), POURED_MS);
    return () => clearTimeout(done);
  }, [hasPoured]);

  return {
    box,
    isPouring: from !== undefined,
    onScroll: (event: UIEvent<Box>) => place.set(event.currentTarget.scrollLeft),
    /** For one of the columns, with the height of its water in pixels. */
    styleOf: (index: number, height: number) =>
      from === undefined
        ? undefined
        : ({ "--turn": Math.max(0, index - from), "--drop": `${height}px` } as CSSProperties),
  };
}
