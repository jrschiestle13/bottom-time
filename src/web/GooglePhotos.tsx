import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";
import { pick } from "./google";
import { messageOf, useLog } from "./log";
import type { Choice } from "./pictures";

const HINT = "Pick photos in Google's window. To find an album, search for its name there.";

/** The button that asks for photos in Google Photos. Only there if this deployment was set up for it. */
export function GooglePhotos({
  busy,
  say,
  onChoose,
}: {
  busy: boolean;
  /** Changes the page's message. */
  say: Dispatch<SetStateAction<string | undefined>>;
  /** Ends once these photos aren't needed from Google any more. */
  onChoose: (photos: Choice[]) => Promise<void>;
}) {
  const { googleClient } = useLog();
  const waiting = useRef<AbortController>(undefined);
  const [isWaiting, setIsWaiting] = useState(false);
  const [problem, setProblem] = useState<string>();
  useEffect(() => () => waiting.current?.abort(), []);
  // Photos from this device may still be on their way, and what became of them has to be said too.
  useEffect(() => {
    if (!problem || busy) return;
    setProblem(undefined);
    say((now) => (now && now !== HINT ? `${now} ${problem}` : problem));
  }, [problem, busy, say]);
  if (!googleClient) return null;

  const dropHint = () => say((now) => (now === HINT ? undefined : now));
  const choose = async () => {
    const mine = new AbortController();
    waiting.current = mine;
    setIsWaiting(true);
    say(HINT);
    try {
      const { photos, forget } = await pick(googleClient, mine.signal);
      if (mine.signal.aborted) {
        forget();
        return;
      }
      setIsWaiting(false);
      dropHint();
      if (photos.length > 0) await onChoose(photos);
      forget();
    } catch (error) {
      if (mine.signal.aborted) return;
      setIsWaiting(false);
      setProblem(messageOf(error));
    }
  };
  const stop = () => {
    waiting.current?.abort();
    setIsWaiting(false);
    dropHint();
  };

  return (
    <button
      type="button"
      className="button"
      aria-disabled={busy && !isWaiting}
      onClick={() => {
        if (isWaiting) stop();
        else if (!busy) choose();
      }}
    >
      {isWaiting ? "Stop waiting for Google Photos" : "Choose from Google Photos"}
    </button>
  );
}
