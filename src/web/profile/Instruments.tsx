import { type CSSProperties, useEffect, useState } from "react";
import type { Dive } from "../../core/dive";
import { formatMoment, peakOf, valueAt } from "../../core/profile";
import type { Readings, Series } from "../../core/source";
import { format, type Measure } from "../../core/units";
import { fetchSeries, mayHaveSeries } from "../api";
import { messageOf } from "../log";
import { useUnits } from "../units";
import "./Instruments.css";
import { Profile, Strip } from "./Profile";

export interface Loading {
  /** Null if the dive has no profile, and undefined until that is known. */
  series: Series | null | undefined;
  problem: string | undefined;
  retry: () => void;
}

/** Fetches the readings of a dive, which are too large to come with the log. */
export function useSeries({ stored }: Dive): Loading {
  const [series, setSeries] = useState<Series | null>();
  const [problem, setProblem] = useState<string>();
  const [tries, setTries] = useState(0);
  const key = stored.sources.map(({ id }) => id).join();

  // biome-ignore lint/correctness/useExhaustiveDependencies: only other imports change the readings
  useEffect(() => {
    let left = false;
    setProblem(undefined);
    fetchSeries(stored).then(
      (found) => left || setSeries(found?.depthMeters?.seconds.length ? found : null),
      (error) => left || setProblem(messageOf(error)),
    );
    return () => {
      left = true;
    };
  }, [key, tries]);

  // Nothing to wait for, so no empty space first.
  if (!mayHaveSeries(stored)) return { series: null, problem: undefined, retry: () => {} };
  return { series, problem, retry: () => setTries(tries + 1) };
}

/** The dive over time. Everything here shows the same moment, and moves together. */
export function Instruments({ series, problem, retry }: Loading) {
  if (problem) {
    return (
      <div role="alert" className="notice">
        <p>The depth profile couldn't be loaded. {problem}</p>
        <button type="button" className="button" onClick={retry}>
          Try again
        </button>
      </div>
    );
  }
  if (series === null) return null;
  // About as tall as the profile, so that what is below doesn't jump far.
  if (!series?.depthMeters) return <div className="deep instruments-loading" />;
  return <Loaded series={series} depth={series.depthMeters} />;
}

interface Line {
  name: string;
  readings: Readings;
  measure: Measure;
}

function Loaded({ series, depth }: { series: Series; depth: Readings }) {
  const [units] = useUnits();
  const [moment, setMoment] = useState(() => peakOf(depth));
  const end = depth.seconds.at(-1) ?? 0;
  const { temperatureCelsius: temperature, tankBar = [] } = series;
  const lines: Line[] = [
    ...(temperature
      ? [{ name: "Temperature", readings: temperature, measure: "temperature" as const }]
      : []),
    ...tankBar.map((readings, index) => ({
      name: tankBar.length > 1 ? `Tank ${index + 1}` : "Tank pressure",
      readings,
      measure: "pressure" as const,
    })),
  ].filter(({ readings }) => readings.seconds.length > 1);

  const show = (readings: Readings, measure: Measure) => {
    const value = valueAt(readings, moment);
    return value === undefined ? undefined : format(value, measure, units);
  };
  const others = lines
    .map(({ readings, measure }) => show(readings, measure))
    .filter((text) => text !== undefined);
  const reading = show(depth, "depth");
  const time = formatMoment(moment);
  const shared = { end, moment, onMove: setMoment };

  return (
    <section className="deep instruments" aria-label="The dive over time">
      <Profile readings={depth} {...shared} />
      <div className="reading">
        <p className="reading-depth">{reading ?? "–"}</p>
        <p className="reading-line">{[`${time} into the dive`, ...others].join(", ")}</p>
      </div>
      <input
        type="range"
        className="moment"
        aria-label="Moment in the dive"
        aria-valuetext={[time, reading ?? "depth not recorded", ...others].join(", ")}
        min={0}
        max={end}
        // Whole seconds; the last one may not be.
        step="any"
        value={moment}
        style={{ "--done": `${end ? (moment / end) * 100 : 0}%` } as CSSProperties}
        onKeyDown={(event) => {
          const steps: Record<string, number> = {
            ArrowLeft: -10,
            ArrowDown: -10,
            ArrowRight: 10,
            ArrowUp: 10,
            PageDown: -60,
            PageUp: 60,
          };
          const by = steps[event.key];
          if (!by) return;
          event.preventDefault();
          setMoment(Math.min(end, Math.max(0, moment + by)));
        }}
        onChange={(event) => setMoment(Math.round(Number(event.target.value)))}
      />
      {lines.map((line) => (
        <Strip key={line.name} {...line} {...shared} />
      ))}
    </section>
  );
}
