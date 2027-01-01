import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import type { Dive } from "../../core/dive";
import type { Placed } from "../../core/photo-times";
import { formatMoment, formatNoDeco, hasLine, peakOf, until, valueAt } from "../../core/profile";
import type { Readings, Series } from "../../core/source";
import { format, type Measure } from "../../core/units";
import { fetchSeries, mayHaveSeries, Unreachable, withReadings } from "../api";
import { TryAgain } from "../LoadProblem";
import { messageOf, useLog } from "../log";
import { hasAngelfishIn } from "../motion/fish";
import { useUnits } from "../units";
import "./Instruments.css";
import { PhotoStrip } from "./PhotoStrip";
import { Profile, Strip } from "./Profile";

/** The moment being looked at, which everything about a dive shares. */
export interface Moment {
  /** The last second of the dive. */
  end: number;
  moment: number;
  onMove: (moment: number) => void;
}

export interface Loading extends Moment {
  /** Null if the dive has no profile, and undefined until that is known. */
  series: Series | null | undefined;
  problem: string | undefined;
  retry: () => Promise<void>;
}

/** Fetches the readings of a dive, which are too large to come with the log. */
export function useSeries({ stored }: Dive): Loading {
  const [series, setSeries] = useState<Series | null>();
  const [problem, setProblem] = useState<string>();
  const [chosen, setChosen] = useState<number>();
  const { copyFrom, isLoggedOut } = useLog();
  // Only the latest answer counts.
  const turn = useRef(0);
  const key = stored.sources.map(({ id }) => id).join();

  const load = async () => {
    const mine = ++turn.current;
    try {
      const found = await fetchSeries(stored);
      if (mine !== turn.current) return;
      setSeries(found ?? null);
      setChosen(undefined);
      setProblem(undefined);
    } catch (error) {
      if (mine === turn.current)
        setProblem(
          error instanceof Unreachable && copyFrom
            ? "Its readings aren't on this device."
            : messageOf(error),
        );
    }
  };

  // biome-ignore lint/correctness/useExhaustiveDependencies: only other imports change the readings
  useEffect(() => {
    // Again once logged in.
    if (isLoggedOut) return;
    setProblem(undefined);
    load();
    return () => {
      turn.current++;
    };
  }, [key, isLoggedOut]);

  const depth = series?.depthMeters;
  // The first and last reading are often a part of a second off a whole one.
  const [start, end] = [depth?.seconds[0] ?? 0, depth?.seconds.at(-1) ?? 0];
  const deepest = useMemo(() => (depth ? peakOf(depth) : 0), [depth]);
  return {
    // Nothing to wait for without an import, so no empty space first.
    series: mayHaveSeries(stored) ? series : null,
    problem,
    retry: load,
    end,
    // The deepest one says most about a dive.
    moment: chosen ?? deepest,
    onMove: (moment) => setChosen(Math.min(end, Math.max(start, moment))),
  };
}

interface WithPhotos {
  /** Those taken during the dive. */
  photos: Placed[];
  onShowPhoto: (id: string) => void;
}

/** The dive over time. Everything here shows the same moment, and moves together. */
export function Instruments({
  dive,
  series,
  problem,
  retry,
  ...shared
}: Loading & WithPhotos & { dive: Dive }) {
  const { isLoggedOut } = useLog();
  // The notice at the foot of the screen says what to do.
  if (isLoggedOut && !series) return null;
  if (problem) {
    return (
      <TryAgain
        problem={`The depth profile couldn't be loaded. ${problem}`}
        retry={retry}
        next=".moment"
      />
    );
  }
  if (series === null) return null;
  if (!series?.depthMeters) return <Blank dive={dive} hasPhotos={shared.photos.length > 0} />;
  const hasAngelfish = hasAngelfishIn(dive.wildlife);
  return (
    <Loaded series={series} depth={series.depthMeters} hasAngelfish={hasAngelfish} {...shared} />
  );
}

const tankName = (index: number, tanks: number) =>
  tanks > 1 ? `Tank ${index + 1}` : "Tank pressure";

/** What will be there, as far as the log can tell, so that nothing below moves when it comes. */
function Blank({ dive, hasPhotos }: { dive: Dive; hasPhotos: boolean }) {
  const source = withReadings(dive.stored)[0];
  const imported = source?.fields;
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
        {source?.kind === "suunto" && <p className="reading-line">&nbsp;</p>}
      </div>
      <div className="moment" />
      {hasPhotos && (
        <div className="strip">
          <p>Photo</p>
          <div className="strip-photo" />
        </div>
      )}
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

function Loaded({
  series,
  depth,
  photos,
  hasAngelfish,
  onShowPhoto,
  ...shared
}: { series: Series; depth: Readings; hasAngelfish: boolean } & WithPhotos & Moment) {
  const [units] = useUnits();
  const { end, moment, onMove } = shared;
  const move = (to: number) => onMove(Math.round(to));
  const lines = useMemo((): Line[] => {
    const { temperatureCelsius: temperature, tankBar = [] } = series;
    return [
      ...(temperature
        ? [{ name: "Temperature", readings: temperature, measure: "temperature" as const }]
        : []),
      ...tankBar.map((readings, index) => ({
        name: tankName(index, tankBar.length),
        readings,
        measure: "pressure" as const,
      })),
    ]
      .map((line) => ({ ...line, readings: until(end, line.readings) }))
      .filter(({ readings }) => hasLine(readings));
  }, [series, end]);
  // With more than one, each pressure stands beside its own tank's name.
  const tanks = lines.filter(({ measure }) => measure === "pressure").length;

  const show = (readings: Readings, measure: Measure) => {
    const value = valueAt(readings, moment);
    return value === undefined ? undefined : format(value, measure, units);
  };
  const now = lines.map((line) => ({
    ...line,
    value: show(line.readings, line.measure),
    apart: tanks > 1 && line.measure === "pressure",
  }));
  const together = now.flatMap(({ value, apart }) => (apart || !value ? [] : value));
  const spoken = now.flatMap(({ name, value, apart }) =>
    value ? (apart ? `${name} at ${value}` : value) : [],
  );
  const reading = show(depth, "depth");
  const time = formatMoment(moment);
  const noDeco = series.noDecoSeconds && valueAt(series.noDecoSeconds, moment);
  const left = noDeco === undefined ? undefined : formatNoDeco(noDeco);

  return (
    <section className="deep instruments" aria-label="The dive over time">
      <Profile
        readings={depth}
        stops={series.safetyStops}
        photos={photos}
        hasAngelfish={hasAngelfish}
        {...shared}
      />
      <div className="reading">
        <p className="reading-depth">{reading ?? "–"}</p>
        <p className="reading-line">{[`${time} into the dive`, ...together].join(", ")}</p>
        {series.noDecoSeconds && (
          <p className="reading-line">
            {left ? `No-deco time ${left.replaceAll(" ", "\u00a0")}` : "\u00a0"}
          </p>
        )}
      </div>
      <input
        type="range"
        className="moment"
        aria-label="Moment in the dive"
        aria-valuetext={[
          time,
          reading ?? "depth not recorded",
          ...spoken,
          ...(left ? [`no-deco time ${left}`] : []),
        ].join(", ")}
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
      <PhotoStrip photos={photos} end={end} moment={moment} onShow={onShowPhoto} />
      {now.map(({ value, apart, ...line }) => (
        <Strip
          key={line.name}
          {...line}
          now={apart ? (value ?? "–") : undefined}
          {...shared}
          onMove={move}
        />
      ))}
    </section>
  );
}
