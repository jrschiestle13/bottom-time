import { type PointerEvent, useId, useMemo } from "react";
import { highest, lowest, middleOfWater, runsOf, valueAt } from "../../core/profile";
import type { Readings } from "../../core/source";
import { formatNumber, formatValue, type Measure, unitFor } from "../../core/units";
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
    onMove(part * end);
  };
  return { onPointerMove: move, onPointerDown: move };
};

/** Water above the seabed, coloured by depth. */
export function Profile({ readings, end, moment, onMove }: Props) {
  const [units] = useUnits();
  const clip = useId();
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
