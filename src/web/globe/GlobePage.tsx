import {
  Component,
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useSearchParams } from "wouter";
import { formatDate } from "../../core/dates";
import { countDives, type Dive } from "../../core/dive";
import { groupByPlace, type Place, positionOf } from "../../core/places";
import { format } from "../../core/units";
import { LoadProblem } from "../LoadProblem";
import { useLog } from "../log";
import { useUnits } from "../units";
import { WaterBar } from "../WaterColumn";
import "./GlobePage.css";

const Globe = lazy(() => import("./Globe"));

const nameOf = ({ name, position }: Place) =>
  name ?? (position ? "Unnamed place" : "Place not recorded");

export function GlobePage() {
  const { dives, problem } = useLog();
  const [params, setParams] = useSearchParams();
  const [large, setLarge] = useState(false);
  const places = useMemo(() => groupByPlace(dives ?? []), [dives]);
  const place = places.find(({ key }) => key === params.get("place"));
  const site = place?.sites.find(({ key }) => key === params.get("site"));

  const box = useRef<HTMLDivElement>(null);
  // What had the focus is gone after choosing in the list, so it moves to what replaced it.
  const list = useRef<HTMLDivElement>(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    list.current?.focus({ preventScroll: true });
  });

  const choose = (placeKey?: string, siteKey?: string) =>
    setParams(
      { ...(placeKey && { place: placeKey }), ...(siteKey && { site: siteKey }) },
      { replace: true },
    );
  const chooseInList = (placeKey?: string) => {
    moveFocus.current = true;
    choose(placeKey);
    // On a phone the map may be out of sight above a long list.
    box.current?.scrollIntoView({ block: "nearest" });
  };
  const known = places.filter(({ name }) => name !== undefined).length;

  return (
    <div className={`globe-page ${large ? "globe-large" : ""}`}>
      <title>Bottom Time</title>
      <div className="globe-text">
        <h1>
          <span className="globe-count">{dives ? dives.length : "–"}</span>
          <span className="globe-line">
            {dives?.length === 1 ? "dive" : "dives"}
            {known > 0 && ` in ${known} ${known === 1 ? "place" : "places"}`}
          </span>
        </h1>
        <LoadProblem />
        {dives?.length === 0 && (
          <p className="notice">
            Add your first dive, or bring in the ones you have.
            <Link href="/import" className="button">
              Import
            </Link>
          </p>
        )}
        <div ref={list} tabIndex={-1} className="globe-list">
          {place ? (
            <Chosen
              name={site ? (site.name ?? "Unnamed site") : nameOf(place)}
              dives={(site ?? place).dives}
              back={site ? nameOf(place) : "All places"}
              onBack={() => chooseInList(site && place.key)}
            />
          ) : (
            <ul className="globe-rows">
              {places.map((one) => (
                <Row key={one.key} place={one} onChoose={() => chooseInList(one.key)} />
              ))}
            </ul>
          )}
        </div>
      </div>
      {(dives || !problem) && (
        <div className="globe-box" ref={box}>
          <NoMap>
            <Suspense>
              {dives && (
                <Globe
                  places={places}
                  chosen={place?.key}
                  chosenSite={site?.key}
                  onChoose={(one, spot) => choose(one.key, spot?.key)}
                />
              )}
            </Suspense>
            <button
              type="button"
              className="globe-size"
              aria-label={large ? "Smaller map" : "Larger map"}
              onClick={() => setLarge(!large)}
            >
              <svg viewBox="0 0 20 20" aria-hidden="true">
                <path d={large ? "M8 2v6H2M12 18v-6h6" : "M12 2h6v6M8 18H2v-6"} />
              </svg>
            </button>
          </NoMap>
        </div>
      )}
    </div>
  );
}

function Row({ place, onChoose }: { place: Place; onChoose: () => void }) {
  const depths = place.dives.flatMap(({ maxDepthMeters }) => maxDepthMeters ?? []);
  const deepest = depths.length > 0 ? Math.max(...depths) : undefined;
  const missing = place.dives.filter((dive) => !positionOf(dive)).length;
  return (
    <li>
      <button type="button" className="globe-row" onClick={onChoose}>
        <span>
          {nameOf(place)}
          {missing > 0 && (
            <small>{place.position ? `${missing} not on the map yet` : "Not on the map yet"}</small>
          )}
        </span>
        <span className="globe-bar">{deepest !== undefined && <WaterBar depth={deepest} />}</span>
        <span>{countDives(place.dives.length)}</span>
        <span className="globe-depth">
          <Depth meters={deepest} />
        </span>
      </button>
    </li>
  );
}

function Chosen({
  name,
  dives,
  back,
  onBack,
}: {
  name: string;
  dives: Dive[];
  back: string;
  onBack: () => void;
}) {
  return (
    <section className="globe-chosen">
      <button type="button" className="button" onClick={onBack}>
        {back}
      </button>
      <h2>{name}</h2>
      <ul className="globe-rows">
        {dives.map((dive) => (
          <li key={dive.id}>
            <Link href={`/dives/${dive.id}`} className="globe-dive">
              <span>
                {dive.siteName ?? "Site not recorded"}
                {!positionOf(dive) && <small>Not on the map yet</small>}
              </span>
              <span>{dive.date ? formatDate(dive.date) : "No date"}</span>
              <span className="globe-depth">
                <Depth meters={dive.maxDepthMeters} />
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Depth({ meters }: { meters: number | undefined }) {
  const [units] = useUnits();
  if (meters !== undefined) return format(meters, "depth", units);
  return (
    <>
      <span aria-hidden="true">–</span>
      <span className="visually-hidden">Depth not recorded</span>
    </>
  );
}

/** Everything else on the page works without the map, so a browser that can't draw it only loses that. */
class NoMap extends Component<{ children: ReactNode }> {
  override state = { failed: false };
  static getDerivedStateFromError = () => ({ failed: true });
  override render() {
    if (!this.state.failed) return this.props.children;
    return <p className="globe-failed">The map can't be shown in this browser.</p>;
  }
}
