import type { Dive, DiveFields } from "./dive";
import { plain } from "./logbook";
import { distanceKm, positionOf } from "./places";
import { SAME_KM } from "./sites";
import type { Source } from "./source";

/** One decimal if there is one, like the project this format was learned from. */
const degrees = (value: number) => Number(value.toFixed(1));

export type Code = { text: string } | { missing: string[] };

/**
 * A dive as the text that the SSI app reads from a QR code. The format is described in docs/research.md.
 * It has room for a name, which is left empty: the dive goes into the log of whoever scans it. `site` is SSI's own
 * number for the dive site.
 */
export function ssiCode(dive: DiveFields, site?: string): Code {
  const { date, entryTime, durationSeconds, maxDepthMeters } = dive;
  const depth = maxDepthMeters?.toFixed(1);
  const missing: string[] = [];
  // A date can be as little as a year.
  if (date?.length !== 10) missing.push("a full date");
  if (!entryTime) missing.push("a start time");
  // A dive can have a recorded zero, but SSI has no use for one.
  if (!durationSeconds) missing.push("a dive time above 0");
  if (!depth || Number(depth) === 0) missing.push("a depth above 0");
  if (missing.length > 0 || durationSeconds === undefined || depth === undefined)
    return { missing };
  const { minWaterTempCelsius: coldest, maxWaterTempCelsius: warmest } = dive;
  const parts: [name: string, value: string | number][] = [
    ["dive_type", 0],
    ["divetime", Math.max(1, Math.round(durationSeconds / 60))],
    // As it was on the clock at the dive site, wherever the code is made.
    ["datetime", `${date}${entryTime}`.replace(/\D/g, "")],
    ["depth_m", depth],
    ["user_firstname", ""],
    ["user_lastname", ""],
  ];
  if (coldest !== undefined) parts.push(["watertemp_c", degrees(coldest)]);
  if (warmest !== undefined) parts.push(["watertemp_max_c", degrees(warmest)]);
  if (site) parts.push(["site", site]);
  return { text: ["dive", "noid", ...parts.map(([name, value]) => `${name}:${value}`)].join(";") };
}

/**
 * An import from SSI that says which of SSI's sites this dive was at: its own, or that of the nearest other dive
 * there. None once the site has another name or was moved, since then it may be another site.
 */
export function ssiVisit(dive: Dive, dives: Dive[]): Source | undefined {
  const name = dive.siteName && plain(dive.siteName);
  if (!name) return undefined;
  const visits = (one: Dive) =>
    one.stored.sources.filter(
      ({ kind, fields }) => kind === "ssi" && fields.siteName && plain(fields.siteName) === name,
    );
  const kmTo = ({ fields }: Source) => {
    const [here, there] = [positionOf(dive), positionOf(fields)];
    return here && there && distanceKm(here, there);
  };
  const own = visits(dive).find((visit) => (kmTo(visit) ?? 0) < SAME_KM);
  if (own) return own;
  return dives
    .flatMap(visits)
    .map((visit) => ({ visit, km: kmTo(visit) ?? (isSamePlace(dive, visit.fields) ? 0 : SAME_KM) }))
    .filter(({ km }) => km < SAME_KM)
    .toSorted((a, b) => a.km - b.km)[0]?.visit;
}

function isSamePlace(dive: DiveFields, visit: DiveFields): boolean {
  const agree = (key: "place" | "country") => {
    const [a, b] = [dive[key], visit[key]];
    return a === undefined || b === undefined ? undefined : plain(a) === plain(b);
  };
  // There is a Santa Maria in many countries.
  return agree("place") === true && agree("country") !== false;
}
