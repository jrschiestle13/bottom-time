import { type CSSProperties, type PointerEvent, useId, useMemo, useRef } from "react";
import type { Dive } from "../../core/dive";
import type { Placed } from "../../core/photo-times";
import {
  BANDS,
  deepestBetween,
  highest,
  lowest,
  middleOfWater,
  runsOf,
  valueAt,
} from "../../core/profile";
import type { Readings, Series } from "../../core/source";
import { format, formatNumber, formatValue, type Measure, unitFor } from "../../core/units";
import { FishInWater } from "../motion/FishInWater";
import { type Surface, Waterline } from "../motion/Waterline";
import { useUnits } from "../units";
import type { Moment } from "./Instruments";

interface Props extends Moment {
  readings: Readings;
}

/** Moves to the moment under the pointer: by hovering with a mouse, by dragging with a finger. */
const follow = (end: number, onMove: (moment: number) => void) => {
  const move = (event: PointerEvent<Element>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const part = (event.clientX - left) / width;
    onMove(part * end);
  };
  return { onPointerMove: move, onPointerDown: move };
};

/** How much of the width the words about a stop take on a narrow phone, with the margin beside them. */
const WORDS = 0.27;

/** Water above the seabed, coloured by depth. */
export function Profile({
  readings,
  stops = [],
  photos,
  wildlife,
  end,
  moment,
  onMove,
}: Props & {
  stops: Series["safetyStops"];
  photos: Placed[];
  wildlife: Dive["wildlife"];
}) {
  const [units] = useUnits();
  const clip = useId();
  const box = useRef<HTMLDivElement>(null);
  const deepest = useMemo(() => Math.max(5, highest(readings.values) ?? 0), [readings]);
  const water = useMemo(
    () =>
      runsOf(readings)
        .map((run) => {
          const [first, last] = [run[0]?.[0], run.at(-1)?.[0]];
          return `M${first} 0${run.map(([second, depth]) => `L${second} ${depth}`).join("")}L${last} 0Z`;
        })
        .join(""),
    [readings],
  );
  const surfaces = useMemo(() => {
    const ends = runsOf(readings).map((run) => [run[0]?.[0] ?? 0, run.at(-1)?.[0] ?? 0] as const);
    return ({ clientHeight }: HTMLElement, width: number): Surface[] => {
      const across = width / (end || 1);
      return ends.map(([first, last]) => ({
        from: first * across,
        to: last * across,
        depthAt: (x) => ((valueAt(readings, x / across) ?? 0) / deepest) * clientHeight,
      }));
    };
  }, [readings, end, deepest]);
  const depth = valueAt(readings, moment);
  const { symbol } = unitFor("depth", units);
  const marks = useMemo(() => {
    const step = unitFor("depth", units).toMetric(units === "metric" ? 10 : 30);
    return Array.from({ length: Math.floor(deepest / step) }, (_, index) => {
      const meters = (index + 1) * step;
      return { meters, spot: middleOfWater(readings, meters) };
    });
  }, [readings, deepest, units]);
  const place = (second: number, meters: number) => ({
    left: `${(second / (end || 1)) * 100}%`,
    top: `${(meters / deepest) * 100}%`,
  });

  return (
    <div ref={box} className="profile" {...follow(end, onMove)}>
      <svg viewBox={`0 0 ${end || 1} ${deepest}`} preserveAspectRatio="none" aria-hidden="true">
        <clipPath id={clip}>
          <path d={water} />
        </clipPath>
        <g clipPath={`url(#${clip})`}>
          {BANDS.map((from, index) => (
            <rect
              key={from}
              y={from}
              width={end || 1}
              height={Math.max(0, deepest - from)}
              fill={`var(--depth-${index})`}
            />
          ))}
        </g>
      </svg>
      <Waterline box={box} surfaces={surfaces} />
      <FishInWater
        readings={readings}
        end={end}
        deepest={deepest}
        words={marks}
        wildlife={wildlife}
      />
      {marks.map(
        ({ meters, spot }) =>
          spot !== undefined && (
            <span
              key={meters}
              className={`profile-mark ${meters > 16 ? "profile-mark-deep" : ""}`}
              style={place(spot, meters)}
            >
              {formatNumber(meters, "depth", units)} {symbol}
            </span>
          ),
      )}
      {stops.map(({ from, to }) => {
        const { left, top } = place(from, deepestBetween(readings, from, to));
        const start = Math.min(from, end * (1 - WORDS));
        const clear = place(to, deepestBetween(readings, start, start + end * WORDS)).top;
        const width = `${((to - from) / (end || 1)) * 100}%`;
        return (
          <div
            key={from}
            className="profile-stop"
            style={
              { "--from": left, "--wide": width, "--under": top, "--clear": clear } as CSSProperties
            }
          >
            <i />
            <p>
              Safety stop{" "}
              <span>{to - from < 60 ? "under 1 min" : format(to - from, "duration", units)}</span>
            </p>
          </div>
        );
      })}
      {photos.map(
        ({ photo, second, depthMeters }) =>
          depthMeters !== undefined && (
            <span key={photo.id} className="profile-photo" style={place(second, depthMeters)} />
          ),
      )}
      {depth !== undefined && <span className="profile-here" style={place(moment, depth)} />}
    </div>
  );
}

/** Something else that was measured, as a line. */
export function Strip({
  name,
  readings,
  measure,
  end,
  now,
  moment,
  onMove,
}: Props & {
  name: string;
  measure: Measure;
  /** The value at the moment, if it isn't shown elsewhere. */
  now: string | undefined;
}) {
  const [units] = useUnits();
  const { symbol } = unitFor(measure, units);
  const [low, high] = [lowest(readings.values) ?? 0, highest(readings.values) ?? 0];
  const line = useMemo(
    () =>
      runsOf(readings)
        .map((run) => `M${run.map(([second, value]) => `${second} ${high - value}`).join("L")}`)
        .join(""),
    [readings, high],
  );
  const range = [low, high].map((value) => formatValue(value, measure, units));
  return (
    <div className="strip">
      <p>
        {now === undefined ? name : `${name}, ${now}`}
        <span>
          {range[0] === range[1] ? range[0] : range.join(" to ")} {symbol}
        </span>
      </p>
      <div className="strip-line" {...follow(end, onMove)}>
        {/* Never less than 2 high, or a steady value would look like a wild one. */}
        <svg
          viewBox={`0 ${Math.min(0, (high - low - 2) / 2)} ${end || 1} ${Math.max(2, high - low)}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path d={line} />
        </svg>
        <span className="strip-here" style={{ left: `${(moment / (end || 1)) * 100}%` }} />
      </div>
    </div>
  );
}
