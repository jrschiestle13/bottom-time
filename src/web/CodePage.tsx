import { encode } from "uqr";
import { Link } from "wouter";
import { formatDate } from "../core/dates";
import type { Dive } from "../core/dive";
import { ssiCode } from "../core/ssi-code";
import { format } from "../core/units";
import "./CodePage.css";
import { LoadProblem } from "./LoadProblem";
import { useLog } from "./log";
import { NotFound } from "./NotFound";
import { useUnits } from "./units";

/** A dive as a QR code, for someone to scan with the SSI app. */
export function CodePage({ id }: { id: string }) {
  const { dives, problem } = useLog();
  const dive = dives?.find((other) => other.id === id);
  if (dives && !dive) return <NotFound />;
  return (
    <>
      <title>Send to SSI · Bottom Time</title>
      <h1 className="heading">Send to SSI</h1>
      {problem && <LoadProblem />}
      {dive && <Code dive={dive} />}
    </>
  );
}

function Code({ dive }: { dive: Dive }) {
  const [units] = useUnits();
  const code = ssiCode(dive);
  const { date, entryTime, durationSeconds = 0, maxDepthMeters = 0 } = dive;
  const back = (
    <Link href={`/dives/${dive.id}`} className="button">
      Back to the dive
    </Link>
  );
  if ("missing" in code) {
    const list = new Intl.ListFormat("en").format(code.missing);
    return (
      <div className="code">
        <p>The SSI app needs {list}, which this dive doesn't have.</p>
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
      <QrCode text={code.text} />
      <div className="code-about">
        <p className="code-dive">
          {[
            dive.siteName,
            `${formatDate(date ?? "")}, ${entryTime}`,
            format(durationSeconds, "duration", units),
            format(maxDepthMeters, "depth", units),
          ]
            .filter(Boolean)
            .join(", ")}
        </p>
        <p>
          Scan this with the QR scanner in the SSI app, on another phone. It adds the dive to the
          log of whoever scans it.
        </p>
        <p className="code-small">
          The code holds the date, time, dive time, depth and water temperature. No names, no
          position and no notes.
        </p>
        {back}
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
