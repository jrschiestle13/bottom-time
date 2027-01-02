import { type Ref, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import type { Dive } from "../../core/dive";
import { format } from "../../core/units";
import { expectSeries } from "../api";
import { useLog } from "../log";
import { useUnits } from "../units";
import "./Descent.css";
import { type Dip, dipScene, leadsToDives } from "./dip";
import { play, STILL } from "./stage";

export interface DescentHandle {
  /** Goes to another page through the water, if it is the way into a dive or out of it. Says whether it does. */
  take: (to: string, go: () => void) => boolean;
  /** Stays on this page, if the other one isn't open yet. */
  cancel: () => void;
}

/** The dive that is gone into or out of between two pages. */
function diveBetween(from: string, to: string, dives: Dive[] = []) {
  const isDown = leadsToDives(from);
  if (!isDown && !leadsToDives(to)) return undefined;
  const dive = dives.find(({ id }) => (isDown ? to : from) === `/dives/${id}`);
  const depthMeters = dive?.maxDepthMeters;
  // Nothing is made up for a dive without a depth.
  return dive && depthMeters ? { dive, depthMeters, isDown } : undefined;
}

const isStill = () => matchMedia(STILL).matches;

/** Water between a page that leads to a dive and that dive, as deep as it went. */
export function Descent({ ref }: { ref: Ref<DescentHandle> }) {
  const { dives } = useLog();
  const [units] = useUnits();
  const [here] = useLocation();
  const [trip, setTrip] = useState<
    Pick<Dip, "depthMeters" | "isDown" | "isHalfway"> & { number: number }
  >();
  /** Each way through the water gets a number, so that a new one starts over. */
  const count = useRef(0);
  /** What to do once the page is out of sight. */
  const pending = useRef<{ to: string; go: () => void }>(undefined);

  const cancel = () => {
    if (pending.current) expectSeries(undefined);
    pending.current = undefined;
    setTrip(undefined);
  };

  useImperativeHandle(ref, () => ({
    cancel,
    take(to, go) {
      // Pressed twice.
      if (pending.current?.to === to) return true;
      // Another page was chosen before the first one opened.
      cancel();
      const between = diveBetween(window.location.pathname, to.replace(/[?#].*/, ""), dives);
      if (!between || isStill()) return false;
      const { dive, ...way } = between;
      // So that the way down costs no time.
      if (way.isDown) expectSeries(dive.stored);
      pending.current = { to, go };
      setTrip({ ...way, isHalfway: false, number: ++count.current });
      return true;
    },
  }));

  // The browser's own buttons have changed the page already, so then it starts under water.
  const latest = useRef({ here, dives });
  latest.current = { here, dives };
  useLayoutEffect(() => {
    const moved = (event: PopStateEvent) => {
      const { here, dives } = latest.current;
      if (pending.current) expectSeries(undefined);
      pending.current = undefined;
      const between = diveBetween(here, window.location.pathname, dives);
      // A phone may have shown the change in its own way, such as under a finger that swiped.
      const isShown = "hasUAVisualTransition" in event && event.hasUAVisualTransition === true;
      if (!between || isShown || isStill()) return setTrip(undefined);
      const { depthMeters, isDown } = between;
      setTrip({ depthMeters, isDown, isHalfway: true, number: ++count.current });
    };
    // Before the router hears of it, which forgets what page it was.
    window.addEventListener("popstate", moved, true);
    return () => window.removeEventListener("popstate", moved, true);
  }, []);

  if (!trip) return null;
  const { number, ...way } = trip;
  return (
    <Water
      key={number}
      {...way}
      write={(meters) => format(meters, "depth", units)}
      onCovered={() => {
        const arrive = pending.current?.go;
        pending.current = undefined;
        arrive?.();
      }}
      onDone={() => setTrip(undefined)}
    />
  );
}

/** The longest it may take until the page changes, if the browser draws too slowly or not at all. */
const AT_MOST_MS = 1000;

function Water(dip: Dip) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const first = useRef(dip);

  useLayoutEffect(() => {
    const { onCovered, onDone } = first.current;
    if (!canvas.current?.getContext("2d")) {
      onCovered();
      onDone();
      return;
    }
    const stop = play(canvas.current, dipScene(first.current));
    const late = setTimeout(() => {
      onCovered();
      onDone();
    }, 2 * AT_MOST_MS);
    const covered = setTimeout(onCovered, AT_MOST_MS);
    return () => {
      stop();
      clearTimeout(late);
      clearTimeout(covered);
    };
  }, []);

  return <canvas ref={canvas} className="descent" />;
}
