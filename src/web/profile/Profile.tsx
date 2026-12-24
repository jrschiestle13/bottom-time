import { type PointerEvent, useId, useMemo } from "react";
import { runsOf, valueAt } from "../../core/profile";
import type { Readings } from "../../core/source";
import { formatValue, type Measure, unitFor } from "../../core/units";
import { useUnits } from "../units";

/** Where each band of docs/style.md starts, in metres. */
const BANDS = [0, 5, 10, 16, 22, 28];

interface Props {
  readings: Readings;
  /** The last second of the dive. */
  end: number;
  moment: number;
  onMove: (moment: number) => void;
}

/** Moves to the moment under the pointer: by hovering with a mouse, by dragging with a finger. */
const follow = (end: number, onMove: (moment: number) => void) => {
  const move = (event: PointerEvent<Element>) => {
    const { left, width } = event.currentTarget.getBoundingClientRect();
    const part = (event.clientX - left) / width;
    onMove(Math.round(Math.min(1, Math.max(0, part)) * end));
  };
  return { onPointerMove: move, onPointerDown: move };
};

/** Water above the seabed, coloured by depth. */
export function Profile({ readings, end, moment, onMove }: Props) {
  const [units] = useUnits();
  const clip = useId();
  const deepest = Math.max(5, ...readings.values);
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
  const depth = valueAt(readings, moment);
  // Every 10 m, or every 30 ft.
  const step = units === "metric" ? 10 : 30 * 0.3048;
  const marks = Array.from(
    { length: Math.floor(deepest / step) },
    (_, index) => (index + 1) * step,
  );
  const { symbol } = unitFor("depth", units);
  const place = (second: number, meters: number) => ({
    left: `${(second / (end || 1)) * 100}%`,
    top: `${(meters / deepest) * 100}%`,
  });

  return (
    <div className="profile" {...follow(end, onMove)}>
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
      {marks.map((meters) => {
        const spot = middleOfWater(readings, meters);
        return (
          spot !== undefined && (
            <span
              key={meters}
              className={`profile-mark ${meters > 16 ? "profile-mark-deep" : ""}`}
              style={place(spot, meters)}
            >
              {formatValue(Math.round(meters * 1000) / 1000, "depth", units).replace(/\.0$/, "")}{" "}
              {symbol}
            </span>
          )
        );
      })}
      {depth !== undefined && <span className="profile-here" style={place(moment, depth)} />}
    </div>
  );
}

/** The middle of the longest stretch below a depth, if it is wide enough to write in. */
function middleOfWater(readings: Readings, meters: number): number | undefined {
  let best: [number, number] | undefined;
  let start: number | undefined;
  const { seconds, values } = readings;
  const last = seconds.at(-1) ?? 0;
  seconds.forEach((second, index) => {
    const below = (values[index] ?? 0) > meters;
    if (below) start ??= second;
    if (start !== undefined && (!below || index === seconds.length - 1)) {
      if (!best || second - start > best[1] - best[0]) best = [start, second];
      start = undefined;
    }
  });
  return best && best[1] - best[0] > last * 0.15 ? (best[0] + best[1]) / 2 : undefined;
}

/** Something else that was measured, as a line. */
export function Strip({
  name,
  readings,
  measure,
  end,
  moment,
  onMove,
}: Props & { name: string; measure: Measure }) {
  const [units] = useUnits();
  const { symbol } = unitFor(measure, units);
  const [low, high] = [Math.min(...readings.values), Math.max(...readings.values)];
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
        {name}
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
