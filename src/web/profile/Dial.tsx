import { type PointerEvent, useEffect, useMemo, useRef, useState } from "react";
import { bandOf, GAP_SECONDS, highest, valueAt } from "../../core/profile";
import { pointAt, reachOf, routeOf, seenFrom, type View } from "../../core/route";
import type { Series } from "../../core/source";
import type { Moment } from "./Instruments";
import "./Dial.css";

/** Marks around the edge, and how far out they reach, in the units of the drawing (200 across). */
const MARKS = 144;
const [EDGE, SHORTEST, LONGEST] = [98, 3, 24];
/** The route stays inside this, clear of the longest marks. */
const MIDDLE = 66;

const ABOVE: View = { turn: 0, tilt: 0 };
const SIDE: View = { turn: 30, tilt: 65 };
/** How long playing a whole dive takes. */
const PLAY_SECONDS = 24;

const thin = (meters: number) => {
  const band = bandOf(meters);
  return `var(--depth-${band}${band > 2 ? "-thin" : ""})`;
};

/** Until the readings are there, it only keeps their place. */
const NOTHING: Series = {};

interface Props extends Moment {
  series: Series | undefined;
}

/** The whole dive once around, longer marks for deeper, and the route in the middle. */
export function Dial({ series = NOTHING, end, moment, onMove }: Props) {
  const { depthMeters: depth } = series;
  const route = useMemo(() => routeOf(series), [series]);
  const [view, setView] = useState(ABOVE);
  const [playing, setPlaying] = useState(false);
  const held = useRef<{ x: number; y: number; view: View } | "edge">(undefined);

  const marks = useMemo(() => {
    const deepest = Math.max(1, highest(depth?.values ?? []) ?? 0);
    return Array.from({ length: MARKS }, (_, index) => {
      const meters = depth && valueAt(depth, ((index + 0.5) / MARKS) * end);
      if (meters === undefined) return undefined;
      const inner = EDGE - SHORTEST - (LONGEST - SHORTEST) * (meters / deepest);
      return { inner, color: thin(meters), angle: ((index + 0.5) / MARKS) * 360 };
    });
  }, [depth, end]);

  // Played from where it is; asking the latest `onMove` each time would restart it.
  const now = useRef({ moment, onMove });
  now.current = { moment, onMove };
  useEffect(() => {
    if (!playing) return;
    let last: number | undefined;
    let frame = requestAnimationFrame(function step(time) {
      const next = now.current.moment + ((time - (last ?? time)) / 1000 / PLAY_SECONDS) * end;
      last = time;
      now.current.onMove(Math.min(end, next));
      if (next >= end) setPlaying(false);
      else frame = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(frame);
  }, [playing, end]);

  const scale = MIDDLE / reachOf(route);
  const seen = route.map((point) => {
    const { x, y } = seenFrom(point, view);
    return { x: x * scale, y: y * scale };
  });
  const here = pointAt(route, moment);
  const spot = here && seenFrom(here, view);

  const lines = route.slice(1).flatMap((point, index) => {
    const [before, from, to] = [route[index], seen[index], seen[index + 1]];
    if (!before || !from || !to || point.second - before.second > GAP_SECONDS) return [];
    const meters = depth && valueAt(depth, point.second);
    return [
      <line
        key={point.second}
        x1={from.x}
        y1={from.y}
        x2={to.x}
        y2={to.y}
        stroke={thin(meters ?? 0)}
        opacity={point.second <= moment ? 1 : 0.4}
      />,
    ];
  });

  const position = (event: PointerEvent<Element>) => {
    const { left, top, width } = event.currentTarget.getBoundingClientRect();
    const across = (value: number) => (value / width) * 200 - 100;
    return { x: across(event.clientX - left), y: across(event.clientY - top) };
  };
  const seek = ({ x, y }: { x: number; y: number }) => {
    const turn = (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1;
    setPlaying(false);
    // Half a turn at once is a slip over the top, where the end meets the start.
    const target =
      Math.abs(turn - moment / end) > 0.5 && held.current ? Math.round(moment / end) : turn;
    onMove(Math.round(target * end));
  };

  const angle = (moment / (end || 1)) * 360;
  const above = view.tilt < 20;
  return (
    <div className="deep dial" inert={series === NOTHING}>
      <svg
        viewBox="-100 -100 200 200"
        role="img"
        aria-label={
          route.length > 0
            ? "The depth through the dive around the edge, and the estimated route in the middle"
            : "The depth through the dive, once around"
        }
        onPointerDown={(event) => {
          const at = position(event);
          const edge = Math.hypot(at.x, at.y) > MIDDLE + 4;
          if (!edge && route.length === 0) return;
          event.currentTarget.setPointerCapture(event.pointerId);
          if (edge) seek(at);
          held.current = edge ? "edge" : { ...at, view };
        }}
        onPointerMove={(event) => {
          if (!held.current) return;
          const at = position(event);
          if (held.current === "edge") return seek(at);
          const { x, y, view: before } = held.current;
          setView({
            turn: before.turn - (at.x - x),
            tilt: Math.min(90, Math.max(0, before.tilt - (at.y - y) * 0.8)),
          });
        }}
        onLostPointerCapture={() => {
          held.current = undefined;
        }}
      >
        {marks.map(
          (mark) =>
            mark && (
              <line
                key={mark.angle}
                y1={-mark.inner}
                y2={-EDGE}
                stroke={mark.color}
                transform={`rotate(${mark.angle})`}
              />
            ),
        )}
        <line
          className="dial-hand"
          y1={LONGEST - EDGE - 3}
          y2={-EDGE}
          transform={`rotate(${angle})`}
        />
        <circle className="dial-middle" r={MIDDLE + 4} />
        <g className="dial-route">{lines}</g>
        {spot && <circle className="dial-here" cx={spot.x * scale} cy={spot.y * scale} r={4} />}
      </svg>
      <div className="dial-buttons">
        <button
          type="button"
          className="button"
          onClick={() => {
            // The last reading is rarely on a whole second.
            if (!playing && moment > end - 1) onMove(0);
            setPlaying(!playing);
          }}
        >
          {playing ? "Pause" : "Play the dive"}
        </button>
        {route.length > 0 && (
          <button type="button" className="button" onClick={() => setView(above ? SIDE : ABOVE)}>
            {above ? "See it from the side" : "See it from above"}
          </button>
        )}
      </div>
      <p className="dial-about">
        Around the edge is the whole dive; longer marks are deeper.
        {route.length > 0 &&
          ` In the middle is your route${above ? ", with north at the top until you turn it" : ""}. Drag it to turn it. The watch estimates it from how you moved, so it can be tens of metres off.`}
      </p>
    </div>
  );
}
