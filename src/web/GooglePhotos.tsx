import { useEffect, useRef, useState } from "react";
import { pick } from "./google";
import { messageOf, useLog } from "./log";
import type { Choice } from "./pictures";

/** The button that asks for photos in Google Photos. Only there if this deployment was set up for it. */
export function GooglePhotos({
  busy,
  say,
  onChoose,
}: {
  busy: boolean;
  /** Shows a message, or takes it away. */
  say: (message: string | undefined) => void;
  onChoose: (photos: Choice[]) => Promise<void>;
}) {
  const { googleClient } = useLog();
  const waiting = useRef<AbortController>(undefined);
  const [isWaiting, setIsWaiting] = useState(false);
  const [picked, setPicked] = useState<Awaited<ReturnType<typeof pick>>>();
  useEffect(() => () => waiting.current?.abort(), []);
  // Other photos may still be on their way, from this device.
  useEffect(() => {
    if (!picked || busy) return;
    setPicked(undefined);
    say(undefined);
    if (picked.photos.length > 0) onChoose(picked.photos).finally(picked.forget);
    else picked.forget();
  }, [picked, busy, say, onChoose]);
  if (!googleClient) return null;

  const choose = async () => {
    const mine = new AbortController();
    waiting.current = mine;
    setIsWaiting(true);
    say("Pick photos in Google's window. To find an album, search for its name there.");
    try {
      const found = await pick(googleClient, mine.signal);
      if (mine.signal.aborted) return;
      setPicked(found);
    } catch (error) {
      if (mine.signal.aborted) return;
      say(messageOf(error));
    }
    setIsWaiting(false);
  };
  const stop = () => {
    waiting.current?.abort();
    setIsWaiting(false);
    if (!busy) say(undefined);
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
