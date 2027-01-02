import { type CSSProperties, lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "wouter";
import { formatDate } from "../../core/dates";
import { countDives, type Dive } from "../../core/dive";
import { groupByPlace, type Place, type Position, positionOf } from "../../core/places";
import { trackOf } from "../../core/route";
import { format } from "../../core/units";
import { fetchSeries, mayHaveSeries } from "../api";
import { BackArrow } from "../BackLink";
import type { PageProps } from "../DiveForm";
import { LoadProblem } from "../LoadProblem";
import { useLog } from "../log";
import { PassingBy } from "../motion/PassingBy";
import { PlaceSuggestion } from "../PlaceSuggestion";
import {
  isOnGlobe,
  isPressedAgain,
  KEEP_SCROLL,
  paramsOf,
  pathOf,
  stepsTo,
  stepsToFirst,
  useReturn,
} from "../trail";
import { useUnits } from "../units";
import { WaterBar } from "../WaterColumn";
import { NoMap } from "./NoMap";
import { nameOf } from "./names";
import { PlaceEditor } from "./PlaceEditor";
import "./GlobePage.css";

const Globe = lazy(() => import("./Globe"));

const titleOf = (place: Place) => nameOf(place, place.position !== undefined);

/** How far in a page of the globe is: all places, one of them, a site there, or a place being named. */
const levelOf = (params: URLSearchParams) =>
  params.has("edit")
    ? 3
    : params.has("site") || params.has("dive")
      ? 2
      : params.has("place")
        ? 1
        : 0;

const addressOf = (params: URLSearchParams) => (params.size > 0 ? `/?${params}` : "/");

/** The way out of what was chosen. */
interface WayBack {
  name: string;
  go: () => void;
}

export function GlobePage({ setUnsaved }: PageProps) {
  const { dives, groups, problem, isLoggedOut, copyFrom } = useLog();
  const [params, setParams] = useSearchParams();
  const [, navigate] = useLocation();
  const leave = useReturn();
  const [hasMap, setHasMap] = useState(true);
  /**
   * In the address, so that a phone's back button makes it smaller instead of leaving. Without a map or dives to show in
   * it, the page stays as it is, because a large map hides everything else.
   */
  const large =
    params.get("map") === "large" && hasMap && (dives !== undefined || !(problem || isLoggedOut));
  const places = useMemo(() => groupByPlace(dives ?? [], groups), [dives, groups]);
  /** Whether the place is being named. In the address, so that leaving it is asked about like leaving a page. */
  const isEditing = params.has("edit");
  const edited = useRef<string[]>([]);
  // Opened from a dive, this shows where it was.
  const wanted = params.get("dive");
  const has = ({ dives }: { dives: Dive[] }) => dives.some(({ id }) => id === wanted);
  const placeKey = params.get("place");
  const place =
    places.find((one) => (wanted ? has(one) : one.key === placeKey)) ??
    // Named in the meantime, also on another device.
    places.find(({ parts }) => parts.some(({ key }) => key === placeKey)) ??
    // Or its name was taken away while it was being changed here.
    (isEditing
      ? places.find(({ parts }) => parts.some(({ key }) => edited.current.includes(key)))
      : undefined);
  useEffect(() => {
    if (place) edited.current = place.parts.map(({ key }) => key);
  }, [place]);
  const site = place?.sites.find((one) => (wanted ? has(one) : one.key === params.get("site")));
  const tracks = useTracks(site?.dives, wanted);

  const unplaced = dives?.filter((dive) => !positionOf(dive)) ?? [];

  const resize = (isLarge: boolean) => {
    const next = new URLSearchParams(params);
    if (isLarge) next.set("map", "large");
    else next.delete("map");
    if (isLarge) return setParams(next, { state: KEEP_SCROLL });
    // Everything looked at in the larger map becomes one step, so that going back never makes it larger again.
    const isLargeToo = (page: string) => isOnGlobe(page) && paramsOf(page).has("map");
    const page = addressOf(next);
    const isBefore = stepsTo((one) => one === page, isLargeToo);
    const first = (stepsTo((one) => !isLargeToo(one)) ?? stepsToFirst() + 1) - 1;
    leave(isBefore ?? first, page);
  };
  const shrink = useRef(() => {});
  shrink.current = () => resize(false);
  // The larger map covers the page, so nothing under it should be reached either.
  useEffect(() => {
    if (!large) return;
    const covered = document.querySelectorAll<HTMLElement>("#root > :not(main)");
    const pressed = ({ key }: KeyboardEvent) => key === "Escape" && shrink.current();
    for (const one of covered) one.inert = true;
    document.addEventListener("keydown", pressed);
    return () => {
      for (const one of covered) one.inert = false;
      document.removeEventListener("keydown", pressed);
    };
  }, [large]);

  const box = useRef<HTMLDivElement>(null);
  // What had the focus is gone after choosing in the list, so it moves to what replaced it.
  const list = useRef<HTMLDivElement>(null);
  const size = useRef<HTMLButtonElement>(null);
  const moveFocus = useRef(false);
  useEffect(() => {
    if (!moveFocus.current) return;
    moveFocus.current = false;
    // In the larger map, the list of all places isn't there.
    const shown = list.current?.checkVisibility() ? list : size;
    shown.current?.focus({ preventScroll: true });
  });

  /**
   * Going further in is a new page, and going out leads back to the one before it. So the browser's back button zooms
   * out a step at a time, however many places were looked at.
   */
  const show = (view: Record<string, string>) => {
    const next = new URLSearchParams({ ...view, ...(large && { map: "large" }) });
    const level = levelOf(next);
    if (level > levelOf(params)) return setParams(next, { state: KEEP_SCROLL });
    const steps =
      level < levelOf(params)
        ? stepsTo(
            (page) => isOnGlobe(page) && levelOf(paramsOf(page)) === level,
            (page) => isOnGlobe(page) && levelOf(paramsOf(page)) > level,
          )
        : undefined;
    leave(steps, addressOf(next));
  };
  const choose = (placeKey?: string, siteKey?: string) =>
    show({ ...(placeKey && { place: placeKey }), ...(siteKey && { site: siteKey }) });
  const chooseInList = (placeKey?: string) => {
    moveFocus.current = true;
    choose(placeKey);
    // On a phone the map may be out of sight above a long list.
    box.current?.scrollIntoView({ block: "nearest" });
  };
  const out: WayBack | undefined = place && {
    name: site ? `Back to ${titleOf(place)}` : "All places",
    go: () => !isPressedAgain() && chooseInList(site && place.key),
  };
  const toWanted = stepsTo((page) => pathOf(page) === `/dives/${wanted}`, isOnGlobe);
  const toDive: WayBack | undefined =
    wanted === null || !site
      ? undefined
      : {
          name: "Back to the dive",
          go: () =>
            !isPressedAgain() &&
            (toWanted ? window.history.go(-toWanted) : navigate(`/dives/${wanted}`)),
        };
  const onMap = toDive ?? out;
  // Such as after the only dive there was deleted. Then it is a step that shows nothing of its own. A copy may only be
  // too old to have it.
  const isLost = dives !== undefined && !copyFrom && !place && levelOf(params) > 0;
  const showAll = useRef(() => {});
  showAll.current = () => show({});
  useEffect(() => {
    if (!isLost) return;
    const timer = setTimeout(() => showAll.current());
    return () => clearTimeout(timer);
  }, [isLost]);

  // The map zooms out on the way back, and has to be in view for that. The browser scrolls just after this.
  useEffect(() => {
    if (large) return;
    const moved = () => {
      if (window.location.pathname !== "/") return;
      const top = window.scrollY;
      requestAnimationFrame(() => {
        window.scrollTo(0, top);
        box.current?.scrollIntoView({ block: "nearest" });
      });
    };
    // Before the page changes, and after Trail, which may keep it from changing.
    window.addEventListener("popstate", moved, true);
    return () => window.removeEventListener("popstate", moved, true);
  }, [large]);

  const known = places.filter(({ name }) => name !== undefined).length;

  return (
    <div
      className={`globe-page ${large ? "globe-large" : ""} ${levelOf(params) > 0 ? "" : "globe-overview"}`}
      style={{ "--digits": String(dives?.length ?? 0).length } as CSSProperties}
    >
      <title>Bottom Time</title>
      <PassingBy />
      <div className="globe-text">
        {!dives && (problem || isLoggedOut) ? (
          <h1 className="heading">Dives</h1>
        ) : (
          <h1>
            <span className="globe-count">{dives ? dives.length : "\u00a0"}</span>
            <span className="globe-line">
              {dives?.length === 1 ? "dive" : "dives"}
              {known > 0 && ` in ${known} ${known === 1 ? "place" : "places"}`}
            </span>
          </h1>
        )}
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
          {place && isEditing ? (
            <PlaceEditor
              key={placeKey}
              setUnsaved={setUnsaved}
              place={place}
              places={places}
              onClose={(key) => chooseInList(key)}
            />
          ) : place ? (
            <Chosen
              name={site ? (site.name ?? "Unnamed site") : titleOf(place)}
              dives={(site ?? place).dives}
              about={
                tracks.length > 0
                  ? wanted
                    ? "The line is the route of the dive you came from, as the watch estimated it. It can be well off."
                    : "Lines are the routes of your latest dives here, as the watch estimated them. They can be well off."
                  : undefined
              }
              back={[toDive, out].filter((way) => way !== undefined)}
              onEdit={
                site || (!place.position && place.name === undefined)
                  ? undefined
                  : () => show({ place: place.key, edit: "1" })
              }
            />
          ) : (
            <>
              {unplaced.length > 0 && (
                <p className="globe-unplaced">
                  <span>{countDives(unplaced.length)} not on the map yet</span>
                  <Link href="/dives/place" className="button">
                    {unplaced.length === 1 ? "Place it" : "Place them"}
                  </Link>
                </p>
              )}
              <PlaceSuggestion />
              <ul className="globe-rows">
                {places.map((one) => (
                  <Row key={one.key} place={one} onChoose={() => chooseInList(one.key)} />
                ))}
              </ul>
            </>
          )}
        </div>
      </div>
      {(dives || !problem) && (
        <div className="globe-box" ref={box}>
          <NoMap onFail={() => setHasMap(false)}>
            <Suspense>
              {dives && (
                <Globe
                  places={places}
                  chosen={place?.key}
                  chosenSite={site?.key}
                  large={large}
                  tracks={tracks}
                  onChoose={(one, spot) => choose(one.key, spot?.key)}
                />
              )}
            </Suspense>
            {/* Not part of the map, so that what is below it doesn't move once that has loaded. While a place is being
                named, the form has its own way out. */}
            {onMap && !isEditing && (
              <button type="button" className="button back-button globe-back" onClick={onMap.go}>
                <BackArrow />
                {onMap.name}
              </button>
            )}
            <button
              type="button"
              className="globe-size"
              ref={size}
              aria-label={large ? "Smaller map" : "Larger map"}
              onClick={() => resize(!large)}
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

const NO_TRACKS: Position[][] = [];
/** Each takes a request, and more lines than this can't be told apart. */
const MOST_TRACKS = 8;

/** The routes swum on these dives, or on the wanted one of them. They come after the map, which is of use without them. */
function useTracks(dives: Dive[] | undefined, wanted: string | null): Position[][] {
  const [tracks, setTracks] = useState(NO_TRACKS);
  useEffect(() => {
    let left = false;
    setTracks(NO_TRACKS);
    const load = async () => {
      const found: Position[][] = [];
      const some = (dives ?? []).filter(
        ({ id, stored }) => mayHaveSeries(stored) && (!wanted || id === wanted),
      );
      // One after another, because all readings at once can take much memory.
      for (const dive of some.slice(0, MOST_TRACKS)) {
        const start = positionOf(dive);
        const series = start && (await fetchSeries(dive.stored).catch(() => undefined));
        if (left) return;
        if (series) found.push(...trackOf(series, start));
      }
      if (found.length > 0) setTracks(found);
    };
    load();
    return () => {
      left = true;
    };
  }, [dives, wanted]);
  return tracks;
}

function Row({ place, onChoose }: { place: Place; onChoose: () => void }) {
  const depths = place.dives.flatMap(({ maxDepthMeters }) => maxDepthMeters ?? []);
  const deepest = depths.length > 0 ? Math.max(...depths) : undefined;
  const missing = place.dives.filter((dive) => !positionOf(dive)).length;
  return (
    <li>
      <button type="button" className="globe-row" onClick={onChoose}>
        <span>
          {titleOf(place)}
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
  about,
  dives,
  back,
  onEdit,
}: {
  name: string;
  about?: string | undefined;
  dives: Dive[];
  back: WayBack[];
  onEdit: (() => void) | undefined;
}) {
  return (
    <section className="globe-chosen">
      {back.map(({ name, go }) => (
        <button key={name} type="button" className="button back-button" onClick={go}>
          <BackArrow />
          {name}
        </button>
      ))}
      {onEdit && (
        <button type="button" className="button" onClick={onEdit}>
          Rename or combine
        </button>
      )}
      <h2>{name}</h2>
      {about && <p className="globe-about">{about}</p>}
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
