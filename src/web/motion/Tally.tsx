import { useEffect, useRef, useState } from "react";
import { useLog } from "../log";
import { type Box, breathe, rise } from "./bubbles";
import { play, STILL } from "./stage";
import "./Tally.css";

interface Gain {
  /** How many dives there were. */
  before: number;
  /** Where the button was that saved them, if it was in view. */
  from: Box | undefined;
}

/** What was just added, until the page that says so takes it. It is gone after that, so it is said only once. */
let gained: Gain | undefined;

/** Lets bubbles go on the next page with a tally. To be called once dives are saved, before their button is gone. */
export function gain(before: number, pressed = document.querySelector("main .button-main")) {
  const button = pressed?.getBoundingClientRect();
  const isSeen = button && button.width > 0 && button.top > 0 && button.top < innerHeight;
  gained = {
    before,
    from: isSeen ? { x: button.left, y: button.top, width: button.width } : undefined,
  };
}

/** Bubbles need this much water above them, in pixels, or they would be there at once. */
const LEAST_RISE = 120;

/** From the button, or from the foot of the window if that isn't well below the number. */
export const startOf = (from: Box | undefined, to: Box): Box =>
  from && from.y > to.y + LEAST_RISE ? from : { x: to.x, y: innerHeight, width: 160 };

/** The bubbles take this long if none is drawn. */
const AT_MOST_MS = 2000;

/** How many dives there are now, which goes up as the bubbles reach it. Nothing if none was just added. */
export function Tally() {
  const [now] = useState(gained);
  const { dives } = useLog();
  const after = dives?.length ?? 0;
  const isMore = now !== undefined && after > now.before;
  const [hasRisen, setHasRisen] = useState(false);
  const [isOver, setIsOver] = useState(false);
  const number = useRef<HTMLElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    gained = undefined;
    if (!now || !isMore || !canvas.current) return;
    const finish = () => {
      setHasRisen(true);
      setIsOver(true);
    };
    if (matchMedia(STILL).matches || !canvas.current.getContext("2d")) return finish();
    const late = setTimeout(finish, AT_MOST_MS);
    const target = () => number.current?.getBoundingClientRect() ?? { x: 0, y: 0, width: 0 };
    let bubbles = breathe(startOf(now.from, target()), target());
    const count = bubbles.length;
    const stop = play(canvas.current, {
      resize() {},
      step(seconds) {
        bubbles = rise(bubbles, target(), seconds);
        // The first few are enough.
        if (bubbles.length < count - 3) setHasRisen(true);
        if (bubbles.length === 0) finish();
      },
      isEmpty: () => bubbles.length === 0,
      draw(pen, colour) {
        pen.fillStyle = colour("--land");
        pen.strokeStyle = colour("--land");
        pen.lineWidth = 1.2;
        for (const { x, y, size, wait } of bubbles) {
          if (wait > 0) continue;
          pen.beginPath();
          pen.arc(x, y, size, 0, 2 * Math.PI);
          pen.globalAlpha = 0.28;
          pen.fill();
          pen.globalAlpha = 1;
          pen.stroke();
        }
      },
    });
    return () => {
      clearTimeout(late);
      stop();
    };
  }, [now, isMore]);

  if (!isMore) return null;
  const shown = hasRisen ? after : now.before;
  const words = shown === 1 ? "dive in your log" : "dives in your log";
  return (
    <div className={`tally ${hasRisen ? "tally-up" : ""}`}>
      <p role="status" className="visually-hidden">
        {hasRisen && `${after} ${words}`}
      </p>
      <b ref={number} aria-hidden="true">
        {shown}
      </b>
      <span aria-hidden="true">{words}</span>
      {!isOver && <canvas ref={canvas} />}
    </div>
  );
}
