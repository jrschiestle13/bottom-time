import {
  type CSSProperties,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "wouter";
import { formatDate } from "../core/dates";
import { countDives, type Dive } from "../core/dive";
import { oldestFirst, placesOf, search, totalsOf } from "../core/logbook";
import { likelyPairs } from "../core/match";
import { placeNamer } from "../core/place-groups";
import { format, formatDuration, formatValue } from "../core/units";
import "./DivesPage.css";
import { purposeOf } from "./facts";
import { LoadProblem } from "./LoadProblem";
import { useLog } from "./log";
import { inColumns, Waterline } from "./motion/Waterline";
import { remembered } from "./trail";
import { UnitsSwitch, useUnits } from "./units";
import { WaterColumn, waterBeside } from "./WaterColumn";

const PURPOSES = [
  [undefined, "Any kind"],
  ["training", "Training"],
  ["fun", "Fun"],
] as const;

export function DivesPage() {
  const { dives, groups, problem } = useLog();
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const place = params.get("place") ?? undefined;
  const purpose = params.get("for") ?? undefined;

  const hasPoured = useRef(false);
  const nameOf = useMemo(() => placeNamer(dives ?? [], groups), [dives, groups]);
  const all = oldestFirst(dives ?? []);
  const shown = search(all, query, nameOf).filter(
    (dive) => (!place || nameOf(dive) === place) && (!purpose || dive.purpose === purpose),
  );
  const places = placesOf(all, nameOf);
  const pairs = useMemo(
    () => likelyPairs((dives ?? []).map(({ stored }) => stored)).length,
    [dives],
  );
  const filtered = query !== "" || place !== undefined || purpose !== undefined;

  const set = (name: string, value: string | undefined) =>
    setParams(
      (old) => {
        if (value) old.set(name, value);
        else old.delete(name);
        return old;
      },
      { replace: true },
    );

  return (
    <>
      <title>Dives · Bottom Time</title>
      <h1 className="heading" aria-live="polite">
        {dives ? countDives(shown.length) : "Dives"}
      </h1>
      <LoadProblem />
      {dives?.length === 0 && (
        <p className="notice">
          Add your first dive. Nothing is required, so start with an old one.
          <Link href="/import" className="button">
            Import dives
          </Link>
          <Link href="/backup" className="button">
            Put back a backup
          </Link>
        </p>
      )}

      {(all.length > 0 || (!dives && !problem)) && (
        <div className="dives-tools">
          <label className="dives-search">
            <span className="visually-hidden">Search your dives</span>
            <input
              type="search"
              placeholder="Search"
              value={query}
              onChange={(event) => set("q", event.target.value)}
            />
          </label>
          <UnitsSwitch />
          {(purpose || all.some((dive) => dive.purpose === "training")) && (
            <fieldset className="choices dives-filter">
              <legend className="visually-hidden">Training or fun</legend>
              {PURPOSES.map(([value, label]) => (
                <button
                  key={label}
                  type="button"
                  className="choice"
                  aria-pressed={purpose === value}
                  onClick={() => set("for", value)}
                >
                  {label}
                </button>
              ))}
            </fieldset>
          )}
          {places.length > 1 && (
            <fieldset className="choices dives-filter" ref={showChosen}>
              <legend className="visually-hidden">Place</legend>
              {[undefined, ...places].map((name) => (
                <button
                  key={name ?? ""}
                  type="button"
                  className="choice"
                  aria-pressed={place === name}
                  onClick={() => set("place", name)}
                >
                  {name ?? "All"}
                </button>
              ))}
            </fieldset>
          )}
        </div>
      )}

      {pairs > 0 && (
        <p className="notice">
          {pairs === 1
            ? "One dive looks like it was logged twice."
            : "Some dives look like they were logged more than once."}
          <Link href="/dives/compare" className="button">
            Compare
          </Link>
        </p>
      )}

      {all.length > 0 && shown.length === 0 && filtered && (
        <div className="notice">
          <p>No dives match.</p>
          <button type="button" className="button" onClick={() => setParams({}, { replace: true })}>
            Show all dives
          </button>
        </div>
      )}
      {shown.length > 0 && (
        <>
          <Columns dives={shown} hasPoured={hasPoured} />
          <TotalsLine dives={shown} />
          <ul className="rows">
            {shown.toReversed().map((dive) => (
              <Row key={dive.id} dive={dive} place={nameOf(dive)} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

/** On a phone the places scroll sideways, and the chosen one may be out of sight. */
function showChosen(box: HTMLFieldSetElement | null) {
  const chosen = box?.querySelector<HTMLElement>('[aria-pressed="true"]');
  if (box && chosen)
    box.scrollLeft = chosen.offsetLeft - (box.clientWidth - chosen.offsetWidth) / 2;
}

/** Height of the deepest column. */
const TALLEST = 230;
/** The least the scale runs to, so that a few shallow dives still look shallow. */
const SCALE_METERS = 30;
/** Long enough for the last column in a wide window to have come down. */
const POURED_MS = 4000;

/** Every dive hanging from the surface. The list below says the same, so this is hidden from readers. */
function Columns({ dives, hasPoured }: { dives: Dive[]; hasPoured: RefObject<boolean> }) {
  const [units] = useUnits();
  const box = useRef<HTMLDivElement>(null);
  const deepest = Math.max(SCALE_METERS, ...dives.map((dive) => dive.maxDepthMeters ?? 0));

  /** The first column in view while they pour down, one after the other. Nothing once they have. */
  const [pouringFrom, setPouringFrom] = useState(hasPoured.current ? undefined : 0);

  const [place] = useState(() => remembered<number>("columns"));
  /** Where they were when a dive was opened from here. */
  const [last] = useState(() => ({ left: place.get(), count: dives.length }));

  // Start at the newest, like the list, or where they were.
  useLayoutEffect(() => {
    const columns = box.current;
    if (!columns) return;
    const left = dives.length === last.count ? last.left : undefined;
    columns.scrollLeft = left ?? columns.scrollWidth;
    setPouringFrom((old) =>
      old === undefined
        ? old
        : Math.floor((columns.scrollLeft / (columns.scrollWidth || 1)) * dives.length),
    );
  }, [dives.length, last]);
  // Only when the page opens, not while searching.
  useEffect(() => {
    hasPoured.current = true;
    const done = setTimeout(() => setPouringFrom(undefined), POURED_MS);
    return () => clearTimeout(done);
  }, [hasPoured]);

  return (
    <div className="surface" aria-hidden="true">
      <div
        className={`columns ${pouringFrom === undefined ? "" : "columns-pouring"}`}
        ref={box}
        tabIndex={-1}
        onScroll={(event) => place.set(event.currentTarget.scrollLeft)}
      >
        {dives.map((dive, index) => (
          <Link
            key={dive.id}
            href={`/dives/${dive.id}`}
            className="column"
            tabIndex={-1}
            style={
              pouringFrom === undefined
                ? undefined
                : ({
                    "--turn": Math.max(0, index - pouringFrom),
                    "--drop": `${((dive.maxDepthMeters ?? 0) * TALLEST) / deepest}px`,
                  } as CSSProperties)
            }
          >
            {dive.maxDepthMeters === undefined ? (
              <>
                <div className="column-unknown" />
                <span className="column-none">No depth</span>
              </>
            ) : (
              <>
                <WaterColumn
                  depth={dive.maxDepthMeters}
                  pixelsPerMeter={TALLEST / deepest}
                  beside={waterBeside(dives, index)}
                />
                <span className="column-depth">
                  {formatValue(dive.maxDepthMeters, "depth", units)}
                </span>
              </>
            )}
          </Link>
        ))}
      </div>
      <Waterline box={box} surfaces={inColumns} />
    </div>
  );
}

function TotalsLine({ dives }: { dives: Dive[] }) {
  const [units] = useUnits();
  const { durationSeconds, timed, maxDepthMeters, countries } = totalsOf(dives);
  const some = timed < dives.length ? `, over ${timed} of ${countDives(dives.length)}` : "";
  return (
    <dl className="totals">
      {durationSeconds !== undefined && (
        <div>
          <dt>Underwater</dt>
          <dd>
            {formatDuration(durationSeconds)}
            <span className="totals-note">{some}</span>
          </dd>
        </div>
      )}
      {maxDepthMeters !== undefined && (
        <div>
          <dt>Deepest</dt>
          <dd>{format(maxDepthMeters, "depth", units)}</dd>
        </div>
      )}
      {countries > 0 && (
        <div>
          <dt>Countries</dt>
          <dd>{countries}</dd>
        </div>
      )}
    </dl>
  );
}

function Row({ dive, place }: { dive: Dive; place: string | undefined }) {
  const { diveNumber, siteName, date, maxDepthMeters, durationSeconds, minWaterTempCelsius } = dive;
  return (
    <li>
      <Link href={`/dives/${dive.id}`} className="row">
        <span className="row-number">{diveNumber}</span>
        <span className="row-name">
          <span className="row-site">{siteName ?? "Site not recorded"}</span>
          {dive.purpose === "training" && <span className="row-training">{purposeOf(dive)}</span>}
        </span>
        <span className="row-place">{place}</span>
        <span className="row-date">{date ? formatDate(date) : "No date"}</span>
        <Value name="Deepest" value={maxDepthMeters} measure="depth" />
        <Value name="Dive time" value={durationSeconds} measure="duration" />
        <Value name="Coldest water" value={minWaterTempCelsius} measure="temperature" />
      </Link>
    </li>
  );
}

function Value({
  name,
  value,
  measure,
}: {
  name: string;
  value: number | undefined;
  measure: "depth" | "duration" | "temperature";
}) {
  const [units] = useUnits();
  return (
    <span className={`row-value row-${measure}`}>
      <span className="visually-hidden">{name} </span>
      {value === undefined ? (
        <>
          <span aria-hidden="true">–</span>
          <span className="visually-hidden">not recorded</span>
        </>
      ) : (
        format(value, measure, units)
      )}
    </span>
  );
}
