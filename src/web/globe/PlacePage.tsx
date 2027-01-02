import { lazy, Suspense, useEffect, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "wouter";
import { formatDate } from "../../core/dates";
import { countDives } from "../../core/dive";
import { fieldsOf } from "../../core/draft";
import { CLOSEST, type Found, readFound } from "../../core/gazetteer";
import { distanceKm, type Position, toPlaceOne, type Unplaced, unplaced } from "../../core/places";
import { labelsFor, positionIn, whereabouts } from "../../core/sites";
import { BackLink } from "../BackLink";
import { LoadProblem } from "../LoadProblem";
import { askFor, Lookup } from "../Lookup";
import { messageOf, useLog } from "../log";
import { Suggestions } from "../Suggestions";
import { SiteCredits, useSites } from "../sites";
import { pathOf, stepsTo, useReturn } from "../trail";
import { NoMap } from "./NoMap";
import type { Spot, Target } from "./Picker";
import "./PlacePage.css";

/** Where the map was sent, and what knew it. */
type Chosen = Target & { by: "database" | "search" };

const Picker = lazy(() => import("./Picker"));

/** Gives dives a position by hand, a site at a time, or only the dive it was opened from. */
export function PlacePage() {
  const { dives, update } = useLog();
  const [params] = useSearchParams();
  const leave = useReturn();
  const [skipped, setSkipped] = useState<string[]>([]);
  const [status, setStatus] = useState<string>();
  const [failure, setFailure] = useState<string>();
  // Stays on the page until all of its dives are saved, though each leaves the list as it is.
  const [saving, setSaving] = useState<Unplaced>();
  const busy = saving !== undefined;
  const [spot, setSpot] = useState<Spot>();
  const [target, setTarget] = useState<Chosen>();
  const database = useSites(true);
  const shown = useRef(true);
  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
    };
  }, []);
  const title = useRef<HTMLHeadingElement & HTMLParagraphElement>(null);
  const map = useRef<HTMLDivElement>(null);
  const says = useRef<HTMLParagraphElement>(null);
  const [mapless, setMapless] = useState(false);

  const only = params.get("dive");
  const groups = useMemo(
    () => (only ? [toPlaceOne(only, dives ?? [])] : unplaced(dives ?? [])),
    [only, dives],
  );
  const left = groups.filter((other) => other && !skipped.includes(other.dives[0]?.id ?? ""));
  const group = saving ?? left[0];
  const first = group?.dives[0];
  const known = useMemo(
    () => (group && !mapless ? whereabouts(database ?? [], group) : []),
    [database, group, mapless],
  );

  // Always given a new one, to go back there after moving away.
  const go = (to: Chosen) => {
    setTarget(to);
    map.current?.scrollIntoView({ block: "nearest" });
    // And what goes with it. Swiping back up to the button would move the map instead.
    says.current?.scrollIntoView({ block: "nearest" });
  };

  // Say what comes next, once it is on the page.
  const [turns, setTurns] = useState(0);
  useEffect(() => {
    if (!turns) return;
    window.scrollTo(0, 0);
    title.current?.focus({ preventScroll: true });
  }, [turns]);

  const next = (text?: string) => {
    setStatus(text);
    setFailure(undefined);
    setSpot(undefined);
    setTarget(undefined);
    setTurns(turns + 1);
  };

  const save = async (at: Position, group: Unplaced) => {
    const { name, dives } = group;
    setSaving(group);
    setFailure(undefined);
    const [longitude, latitude] = at;
    let done = 0;
    try {
      for (const dive of dives) {
        await update(dive, { ...fieldsOf(dive), latitude, longitude });
        done++;
      }
      if (!shown.current) return;
      const dive = `/dives/${only}`;
      if (only)
        leave(
          stepsTo(
            (page) => pathOf(page) === dive,
            () => false,
          ),
          dive,
        );
      else next(`${name ?? "The dive"} is on the map.`);
    } catch (error) {
      setFailure(
        `${done > 0 ? `Placed ${countDives(done)}, then it stopped. ` : ""}${messageOf(error)}`,
      );
    }
    setSaving(undefined);
  };

  return (
    <>
      <title>Put on the map · Bottom Time</title>
      <BackLink
        otherwise={only ? [`/dives/${only}`, "Back to the dive"] : ["/", "Back to the map"]}
      />
      <h1 className="heading">Where?</h1>
      <LoadProblem />
      {dives && !group && (
        <div className="notice">
          <p ref={title} tabIndex={-1}>
            {only
              ? "That dive isn't in your log."
              : dives.length === 0
                ? "There are no dives to put on the map yet."
                : skipped.length > 0
                  ? "That was the last one."
                  : "Every dive is on the map."}
          </p>
          {dives.length > 0 ? (
            <Link href="/" className="button button-main">
              Go to the globe
            </Link>
          ) : (
            <Link href="/dives/new" className="button button-main">
              Add a dive
            </Link>
          )}
        </div>
      )}
      {group && first && (
        <>
          <div className="place-now">
            <div>
              {!only && (
                <p role="status">
                  {status} {left.length} to go.
                </p>
              )}
              <h2 ref={title} tabIndex={-1}>
                {group.name ?? "Site not recorded"}
              </h2>
              <p>{aboutOf(group)}</p>
              {!mapless && (
                <p className="place-spot" ref={says}>
                  <span>{spotOf(group, spot, known.length > 0, target)}</span>
                  {spotsOf(group).map((text) => (
                    <span key={text} className="place-room" data-text={text} aria-hidden />
                  ))}
                </p>
              )}
            </div>
            <div className="place-buttons">
              {mapless ? (
                <Link href={`/dives/${first.id}/edit`} className="button button-main">
                  Type its position
                </Link>
              ) : (
                <button
                  type="button"
                  className="button button-main"
                  aria-disabled={busy || !spot?.isStill}
                  onClick={() => {
                    if (!busy && spot?.isStill) save(spot.position, group);
                  }}
                >
                  {group.dives.length > 1 ? `Place ${countDives(group.dives.length)}` : "Place it"}
                </button>
              )}
              {!only && (
                <button
                  type="button"
                  className="button"
                  aria-disabled={busy}
                  onClick={() => {
                    if (busy) return;
                    setSkipped([...skipped, first.id]);
                    next();
                  }}
                >
                  Skip
                </button>
              )}
            </div>
          </div>
          {failure && (
            <p role="alert" className="notice">
              {failure}
            </p>
          )}
          <div className="place-map" ref={map}>
            <NoMap onFail={() => setMapless(true)}>
              <Suspense>
                <Picker key={first.id} start={group.start} target={target} onMove={setSpot} />
              </Suspense>
            </NoMap>
          </div>
          {!mapless && (
            <div className="place-search">
              <Lookup
                key={first.id}
                label="Go to a place"
                service="OpenStreetMap"
                start={group.place}
                action="Search"
                ask={search}
                hint="Pick one, and the map goes there."
              >
                {(found) => (
                  <Suggestions
                    title="Found:"
                    labels={found.map(({ name }) => name)}
                    onPick={(index) => {
                      const place = found[index];
                      if (place) go({ ...place, by: "search" });
                    }}
                  >
                    <a
                      href="https://www.openstreetmap.org/copyright"
                      rel="noreferrer"
                      target="_blank"
                    >
                      © OpenStreetMap contributors
                    </a>
                  </Suggestions>
                )}
              </Lookup>
            </div>
          )}
          {/* Below, because they can come later than the map and mustn't push it down. */}
          {known.length > 0 && (
            <div className="place-known">
              <Suggestions
                title="Known sites:"
                labels={labelsFor(known, group.name ?? "")}
                onPick={(index) => {
                  const site = known[index];
                  if (site)
                    go({ position: positionIn(site), zoom: CLOSEST, isSpot: true, by: "database" });
                }}
              >
                <SiteCredits />
              </Suggestions>
            </div>
          )}
        </>
      )}
    </>
  );
}

/** Asks OpenStreetMap. Its rules want to know which app asks, so this says the app's address. */
async function search(query: string): Promise<Found[]> {
  const params = new URLSearchParams({
    q: query,
    format: "jsonv2",
    limit: "5",
    "accept-language": "en",
  });
  const address = `https://nominatim.openstreetmap.org/search?${params}`;
  return readFound(await askFor(address, { referrerPolicy: "strict-origin" }));
}

/** What helps to remember where it was. */
function aboutOf({ place, dives }: Unplaced): string {
  const dates = dives.flatMap(({ date }) => (date ? formatDate(date) : []));
  const [newest = "No date"] = dates;
  const oldest = dates.at(-1);
  const span = !oldest || oldest === newest ? newest : `${oldest} to ${newest}`;
  const when = dives.length > 1 ? `${countDives(dives.length)}, ${span}` : span;
  return `${[place, when].filter(Boolean).join(", ")}.`;
}

/**
 * Everything the pin can say while this is placed, with the widest coordinates there are. Also what it only
 * says with known sites, because those can come later.
 */
function spotsOf(group: Unplaced): string[] {
  const somewhere: Position = [-100.00001, -10.00001];
  const at = (position: Position): Spot => ({ position, isStill: true });
  return [
    ...new Set([
      spotOf(group, undefined, false),
      spotOf(group, undefined, true),
      spotOf(group, group.start && at(group.start.position), false),
      spotOf(group, at(somewhere), false),
      ...(["database", "search"] as const).flatMap((by) => {
        const chosen = { position: somewhere, zoom: CLOSEST, isSpot: true, by };
        return [undefined, at(somewhere)].map((spot) => spotOf(group, spot, true, chosen));
      }),
    ]),
  ];
}

/** What the pin says, or what to do before it says anything. */
function spotOf(
  { start }: Unplaced,
  spot: Spot | undefined,
  hasKnown: boolean,
  chosen?: Chosen,
): string {
  if (!spot) {
    if (hasKnown && !chosen) {
      const how = start ? "move the map" : "zoom in";
      return `Choose a known site below the map, or ${how} until the pin is where you dived.`;
    }
    // From a whole country it takes both, and from a town only the first.
    if (chosen) return "Move the map, and zoom in or tap, until the pin is where you dived.";
    return start
      ? "Move the map or tap until the pin is where you dived."
      : "Search for a place below the map, or zoom in until the pin is where you dived.";
  }
  const [longitude, latitude] = spot.position;
  if (chosen && distanceKm(chosen.position, spot.position) < 0.002) {
    const what = chosen.by === "search" ? "OpenStreetMap has it" : "the known site is";
    return `The pin is where ${what}. Move the map to where you dived.`;
  }
  if (start && distanceKm(start.position, spot.position) < 0.002) {
    return start.from === "dive"
      ? "The pin is where it was before. Move the map to correct it."
      : "The pin is where another dive at this site was. Move the map to correct it.";
  }
  return `The pin is at ${latitude}, ${longitude}.`;
}
