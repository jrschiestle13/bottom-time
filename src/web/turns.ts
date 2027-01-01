import { useEffect, useRef, useState } from "react";
import { messageOf } from "./log";
import type { Choice } from "./pictures";

interface Turn {
  photos: Choice[];
  /** Whether it adds to what the page says, which hasn't been read yet. */
  adds: boolean;
  done: () => void;
}

/**
 * Photos can come from two windows at any time, this device's and Google's. This lets `work` have them one lot at a time,
 * each once the page isn't `busy`. `work` has to make it busy right away, and to keep what the page says if the lot `adds` to
 * it: if it had to wait for other work, or comes from a window in front of the page.
 */
export function useTurns(busy: boolean, work: (photos: Choice[], adds: boolean) => Promise<void>) {
  const turns = useRef<Turn[]>([]);
  const wasBusy = useRef(busy);
  const [, setCount] = useState(0);
  // After every render: a new lot and the end of the work before both cause one.
  useEffect(() => {
    wasBusy.current = busy;
    if (busy) for (const turn of turns.current) turn.adds = true;
    const next = busy ? undefined : turns.current.shift();
    if (next) work(next.photos, next.adds).finally(next.done);
  });
  useEffect(
    () => () => {
      for (const { done } of turns.current.splice(0)) done();
    },
    [],
  );
  return (photos: Choice[], adds = false) =>
    new Promise<void>((done) => {
      turns.current.push({ photos, adds: adds || wasBusy.current, done });
      setCount((count) => count + 1);
    });
}

/** Puts more after what the page says already. */
export const andSay = (more: (string | false | undefined)[]) => (now: string | undefined) =>
  [now, ...more].filter(Boolean).join(" ") || undefined;

/** Why none came after this one. */
export const stoppedAt = ({ name }: Choice, error: unknown) =>
  `Stopped at ${name}. ${messageOf(error)} Choose it and the rest again.`;
