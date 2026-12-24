import { type CSSProperties, useEffect, useState } from "react";
import type { Dive } from "../../core/dive";
import { formatMoment, peakOf, runsOf, valueAt } from "../../core/profile";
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
      (found) => left || setSeries((found?.depthMeters?.seconds.length ?? 0) > 1 ? found : null),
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
export function Instruments({ dive, series, problem, retry }: Loading & { dive: Dive }) {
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
  if (!series?.depthMeters) return <Blank dive={dive} />;
  return <Loaded series={series} depth={series.depthMeters} />;
}

const tankName = (index: number, tanks: number) =>
  tanks > 1 ? `Tank ${index + 1}` : "Tank pressure";

/** What will be there, as far as the log can tell, so that nothing below moves when it comes. */
function Blank({ dive }: { dive: Dive }) {
  const imported = dive.stored.sources.find(({ kind }) => kind !== "ssi")?.fields;
  const tanks = (imported?.tanks ?? []).filter(({ startBar }) => startBar !== undefined);
  const names = [
    ...(imported?.minWaterTempCelsius === undefined ? [] : ["Temperature"]),
    ...tanks.map((_, index) => tankName(index, tanks.length)),
  ];
  return (
    <section className="deep instruments" aria-label="The dive over time" aria-busy="true">
      <div className="profile" />
      <div className="reading">
        <p className="reading-depth">&nbsp;</p>
        <p className="reading-line">&nbsp;</p>
      </div>
      <div className="moment" />
      {names.map((name) => (
        <div key={name} className="strip">
          <p>{name}</p>
          <div className="strip-line" />
        </div>
      ))}
    </section>
  );
}

interface Line {
  name: string;
  readings: Readings;
  measure: Measure;
}

function Loaded({ series, depth }: { series: Series; depth: Readings }) {
  const [units] = useUnits();
  const [moment, setMoment] = useState(() => peakOf(depth));
  // The first and last reading are often a part of a second off a whole one.
  const [start, end] = [depth.seconds[0] ?? 0, depth.seconds.at(-1) ?? 0];
  const move = (to: number) => setMoment(Math.min(end, Math.max(start, Math.round(to))));
  const { temperatureCelsius: temperature, tankBar = [] } = series;
  const lines: Line[] = [
    ...(temperature
      ? [{ name: "Temperature", readings: temperature, measure: "temperature" as const }]
      : []),
    ...tankBar.map((readings, index) => ({
      name: tankName(index, tankBar.length),
      readings,
      measure: "pressure" as const,
    })),
    // One reading here and there makes no line.
  ].filter(({ readings }) => runsOf(readings).some((run) => run.length > 1));

  const show = (readings: Readings, measure: Measure) => {
    const value = valueAt(readings, moment);
    return value === undefined ? undefined : format(value, measure, units);
  };
  const others = lines
    .map(({ name, readings, measure }) => {
      const value = show(readings, measure);
      const which = measure === "pressure" && tankBar.length > 1 ? `${name.toLowerCase()} ` : "";
      return value && which + value;
    })
    .filter((text) => text !== undefined);
  const reading = show(depth, "depth");
  const time = formatMoment(moment);
  const shared = { end, moment, onMove: move };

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
        style={{ "--done": end ? moment / end : 0 } as CSSProperties}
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
          move(moment + by);
        }}
        onChange={(event) => move(Number(event.target.value))}
      />
      {lines.map((line) => (
        <Strip key={line.name} {...line} {...shared} />
      ))}
    </section>
  );
}
