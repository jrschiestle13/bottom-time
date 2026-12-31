import { useEffect, useRef, useState } from "react";
import { pick } from "./google";
import { messageOf, useLog } from "./log";
import type { Choice } from "./pictures";

/** The button that asks for photos in Google Photos. Only there if this deployment was set up for it. */
export function GooglePhotos({
  busy,
  onChoose,
}: {
  busy: boolean;
  onChoose: (photos: Choice[]) => Promise<void>;
}) {
  const { googleClient } = useLog();
  const [message, setMessage] = useState<string>();
  const waiting = useRef<AbortController>(undefined);
  const [isWaiting, setIsWaiting] = useState(false);
  useEffect(() => () => waiting.current?.abort(), []);
  if (!googleClient) return null;

  const choose = async () => {
    const mine = new AbortController();
    waiting.current = mine;
    setIsWaiting(true);
    setMessage("Pick photos in Google's window. To find an album, search for its name there.");
    try {
      const { photos, forget } = await pick(googleClient, mine.signal);
      if (mine.signal.aborted) return;
      setMessage(undefined);
      setIsWaiting(false);
      if (photos.length > 0) await onChoose(photos);
      forget();
    } catch (error) {
      if (mine.signal.aborted) return;
      setMessage(messageOf(error));
    }
    setIsWaiting(false);
  };
  const stop = () => {
    waiting.current?.abort();
    setIsWaiting(false);
    setMessage(undefined);
  };

  return (
    <>
      <button
        type="button"
        className="button"
        aria-disabled={busy}
        onClick={() => {
          if (isWaiting) stop();
          else if (!busy) choose();
        }}
      >
        {isWaiting ? "Stop waiting for Google" : "Choose from Google Photos"}
      </button>
      <p role="status">{message}</p>
    </>
  );
}
