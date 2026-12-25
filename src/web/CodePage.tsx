import { useEffect, useState } from "react";
import { encode } from "uqr";
import { Link } from "wouter";
import { formatDate } from "../core/dates";
import type { Dive } from "../core/dive";
import { ssiCode, ssiVisit } from "../core/ssi-code";
import { format } from "../core/units";
import { fetchSsiSite } from "./api";
import "./CodePage.css";
import { LoadProblem } from "./LoadProblem";
import { useLog } from "./log";
import { NotFound } from "./NotFound";
import { useUnits } from "./units";

/** A dive as a QR code, for someone to scan with the SSI app. */
export function CodePage({ id }: { id: string }) {
  const { dives } = useLog();
  const dive = dives?.find((other) => other.id === id);
  if (dives && !dive) return <NotFound />;
  return (
    <>
      <title>Send to SSI · Bottom Time</title>
      <h1 className="heading">Send to SSI</h1>
      <LoadProblem />
      {dive && <Code dive={dive} />}
    </>
  );
}

/** How long to look for the site before making do without. Someone may be waiting with a phone in hand. */
const PATIENCE = 5000;

/**
 * SSI's number for the site of an import. The code waits for it, because it mustn't change while someone scans it.
 */
function useSsiSite(visit: string | undefined) {
  const [found, setFound] = useState<{ visit: string; site: string | undefined }>();
  useEffect(() => {
    if (!visit) return;
    const stop = new AbortController();
    let isGone = false;
    const timer = setTimeout(() => stop.abort(), PATIENCE);
    fetchSsiSite(visit, stop.signal)
      .catch(() => undefined)
      .then((site) => {
        clearTimeout(timer);
        if (!isGone) setFound({ visit, site });
      });
    return () => {
      isGone = true;
      clearTimeout(timer);
      stop.abort();
    };
  }, [visit]);
  const isLooking = visit !== undefined && found?.visit !== visit;
  const site = isLooking ? undefined : found?.site;
  return { site, isLooking, hasFailed: visit !== undefined && !isLooking && !site };
}

function Code({ dive }: { dive: Dive }) {
  const [units] = useUnits();
  const { dives = [] } = useLog();
  const isPossible = "text" in ssiCode(dive);
  const { site, isLooking, hasFailed } = useSsiSite(
    isPossible ? ssiVisit(dive, dives)?.id : undefined,
  );
  const code = ssiCode(dive, site);
  const { date, entryTime, durationSeconds, maxDepthMeters } = dive;
  const warm = (dive.minWaterTempCelsius ?? dive.maxWaterTempCelsius) !== undefined;
  const held = [
    "date",
    "time",
    "dive time",
    "depth",
    ...(warm ? ["water temperature"] : []),
    ...(site ? ["SSI's number for the dive site"] : []),
  ];
  const back = (
    <Link href={`/dives/${dive.id}`} className="button">
      Back to the dive
    </Link>
  );
  if ("missing" in code) {
    const list = new Intl.ListFormat("en").format(code.missing);
    return (
      <div className="code">
        <p>Before the SSI app can take this dive, it needs {list}.</p>
        <p className="code-buttons">
          <Link href={`/dives/${dive.id}/edit`} className="button">
            Edit the dive
          </Link>
          {back}
        </p>
      </div>
    );
  }
  return (
    <div className="code">
      {isLooking ? <div className="code-qr" /> : <QrCode text={code.text} />}
      <div className="code-about">
        <p className="code-dive">
          {[
            dive.siteName,
            date && formatDate(date),
            entryTime,
            durationSeconds !== undefined && format(durationSeconds, "duration", units),
            maxDepthMeters !== undefined && format(maxDepthMeters, "depth", units),
          ]
            .filter(Boolean)
            .join(", ")}
        </p>
        <p>
          Scan this with the QR scanner in the SSI app, on another phone. It adds the dive to the
          log of whoever scans it.
        </p>
        {back}
        {/* Last, so that nothing moves when the site is found. */}
        <p className="code-small" role="status">
          {isLooking
            ? "Looking up the dive site…"
            : `The code holds the ${new Intl.ListFormat("en").format(held)}. ${site ? "No names" : "No names, no position"} and no notes.`}
          {hasFailed && " The dive site isn't in it, because it couldn't be looked up."}
        </p>
      </div>
    </div>
  );
}

function QrCode({ text }: { text: string }) {
  // The empty edge is part of the code: scanners need 4 squares of it.
  const { data, size } = encode(text, { ecc: "M", border: 4 });
  const squares = data.flatMap((row, y) =>
    row.flatMap((dark, x) => (dark ? [`M${x} ${y}h1v1h-1z`] : [])),
  );
  return (
    <svg
      className="code-qr"
      viewBox={`0 0 ${size} ${size}`}
      role="img"
      aria-label="QR code of this dive for the SSI app"
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={squares.join("")} fill="#000" />
    </svg>
  );
}
