import { type Dispatch, type SetStateAction, useEffect, useRef, useState } from "react";
import { pick } from "./google";
import { messageOf, useLog } from "./log";
import type { Choice } from "./pictures";
import { andSay } from "./turns";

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
  onChoose: (photos: Choice[], adds: boolean) => Promise<void>;
}) {
  const { googleClient } = useLog();
  const waiting = useRef<AbortController>(undefined);
  const [isWaiting, setIsWaiting] = useState(false);
  useEffect(() => () => waiting.current?.abort(), []);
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
      if (photos.length > 0) await onChoose(photos, true);
      forget();
    } catch (error) {
      if (mine.signal.aborted) return;
      setIsWaiting(false);
      dropHint();
      say(andSay([messageOf(error)]));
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
