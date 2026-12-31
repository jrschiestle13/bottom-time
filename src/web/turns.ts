import { useEffect, useRef, useState } from "react";
import type { Choice } from "./pictures";

interface Turn {
  photos: Choice[];
  /** Whether something else was going on when it came. */
  hasWaited: boolean;
  done: () => void;
}

/**
 * Photos can come from two windows at any time, this device's and Google's. This lets `work` have them one lot at a time,
 * each once the page isn't `busy`. `work` has to make it busy right away. After a wait, what the page says about the work
 * before hasn't been read yet.
 */
export function useTurns(
  busy: boolean,
  work: (photos: Choice[], hasWaited: boolean) => Promise<void>,
) {
  const turns = useRef<Turn[]>([]);
  const wasBusy = useRef(busy);
  const [, setCount] = useState(0);
  // After every render: a new lot and the end of the work before both cause one.
  useEffect(() => {
    wasBusy.current = busy;
    if (busy) for (const turn of turns.current) turn.hasWaited = true;
    const next = busy ? undefined : turns.current.shift();
    if (next) work(next.photos, next.hasWaited).finally(next.done);
  });
  useEffect(
    () => () => {
      for (const { done } of turns.current.splice(0)) done();
    },
    [],
  );
  return (photos: Choice[]) =>
    new Promise<void>((done) => {
      turns.current.push({ photos, hasWaited: wasBusy.current, done });
      setCount((count) => count + 1);
    });
}

/** Puts more after what the page says already. */
export const andSay = (more: (string | false | undefined)[]) => (now: string | undefined) =>
  [now, ...more].filter(Boolean).join(" ") || undefined;
