import { useEffect, useState } from "react";
import type { Choice } from "./pictures";

interface Turn {
  photos: Choice[];
  done: () => void;
}

/**
 * Photos can come from two windows at any time, this device's and Google's. This lets `work` have them one lot at a time,
 * each once the page isn't `busy`. `work` has to make it busy right away.
 */
export function useTurns(busy: boolean, work: (photos: Choice[]) => Promise<void>) {
  const [turns, setTurns] = useState<Turn[]>([]);
  useEffect(() => {
    const [next, ...rest] = turns;
    if (!next || busy) return;
    setTurns(rest);
    work(next.photos).finally(next.done);
  }, [turns, busy, work]);
  return (photos: Choice[]) =>
    new Promise<void>((done) => {
      setTurns((all) => [...all, { photos, done }]);
    });
}
