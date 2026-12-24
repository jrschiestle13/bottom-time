import { lazy, Suspense, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "wouter";
import { formatDate } from "../../core/dates";
import { countDives } from "../../core/dive";
import { fieldsOf } from "../../core/draft";
import { type Position, toPlace, type Unplaced, unplaced } from "../../core/places";
import { LoadProblem } from "../LoadProblem";
import { messageOf, useLog } from "../log";
import { NoMap } from "./NoMap";
import "./PlacePage.css";

const Picker = lazy(() => import("./Picker"));

/** Gives dives a position by hand, a site at a time. Opened from a dive, only that one. */
export function PlacePage() {
  const { dives, update } = useLog();
  const [params] = useSearchParams();
  const [, navigate] = useLocation();
  const [skipped, setSkipped] = useState<string[]>([]);
  const [status, setStatus] = useState<string>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [position, setPosition] = useState<Position>();
  const heading = useRef<HTMLHeadingElement>(null);

  const only = params.get("dive");
  const chosen = dives?.find(({ id }) => id === only);
  const groups = only
    ? chosen && dives
      ? [toPlace(chosen, dives)]
      : []
    : unplaced(dives ?? []).filter(({ dives: [dive] }) => !skipped.includes(dive?.id ?? ""));
  const [group] = groups;
  const first = group?.dives[0];

  const next = (text?: string) => {
    setStatus(text);
    setFailure(undefined);
    setPosition(undefined);
    heading.current?.focus();
    window.scrollTo(0, 0);
  };

  const save = async (at: Position, { name, dives }: Unplaced) => {
    setBusy(true);
    setFailure(undefined);
    const [longitude, latitude] = at;
    let done = 0;
    try {
      for (const dive of dives) {
        await update(dive, { ...fieldsOf(dive), latitude, longitude });
        done++;
      }
      if (only) navigate(`/dives/${only}`, { replace: true });
      else next(`${name ?? "The dive"} is on the map.`);
    } catch (error) {
      setFailure(
        `${done > 0 ? `Placed ${countDives(done)}, then it stopped. ` : ""}${messageOf(error)}`,
      );
    }
    setBusy(false);
  };

  return (
    <>
      <title>Put on the map · Bottom Time</title>
      <h1 className="heading" ref={heading} tabIndex={-1}>
        Put on the map
      </h1>
      <LoadProblem />
      <div role="status">{status && <p className="notice">{status}</p>}</div>
      {dives && !group && (
        <p className="notice">
          {only
            ? "That dive isn't in your log."
            : skipped.length > 0
              ? "That was the last one."
              : "Every dive is on the map."}
          <Link href="/" className="button button-main">
            Go to the globe
          </Link>
        </p>
      )}
      {group && first && (
        <>
          <div className="place-now">
            <div>
              <h2>{group.name ?? "Site not recorded"}</h2>
              <p>{aboutOf(group)}</p>
            </div>
            <div className="place-buttons">
              <button
                type="button"
                className="button button-main"
                aria-disabled={busy || !position}
                onClick={() => {
                  if (!busy && position) save(position, group);
                }}
              >
                {group.dives.length > 1 ? `Place ${countDives(group.dives.length)}` : "Place it"}
              </button>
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
          <div className="place-map">
            <NoMap>
              <Suspense>
                <Picker key={first.id} start={group.start} onMove={setPosition} />
              </Suspense>
            </NoMap>
          </div>
          <p className="place-spot">
            {position
              ? `${position[1]}, ${position[0]}`
              : "Zoom in or tap until the pin is where you dived."}
          </p>
        </>
      )}
    </>
  );
}

/** What helps to remember where it was, and why the map starts where it does. */
function aboutOf({ place, dives, start }: Unplaced): string {
  const [first] = dives;
  const when =
    dives.length > 1 ? countDives(dives.length) : first?.date ? formatDate(first.date) : "No date";
  const where = start?.exact
    ? "The pin is where it was placed before. Move the map to correct it."
    : "Move the map until the pin is on the dive site.";
  return `${[place, when].filter(Boolean).join(", ")}. ${where}`;
}
