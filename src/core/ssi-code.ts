import type { Dive, DiveFields } from "./dive";
import { plain } from "./logbook";
import { distanceKm, positionOf } from "./places";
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

/** Two dives at one site start farther apart than this only if the sites just share a name, like a house reef. */
const SAME_NAME_KM = 2;

/**
 * An import from SSI that says which of SSI's sites this dive was at: its own, or that of another dive there. None
 * once the site has another name than SSI gave it, since then it may be another site.
 */
export function ssiVisit(dive: Dive, dives: Dive[]): Source | undefined {
  const name = dive.siteName && plain(dive.siteName);
  if (!name) return undefined;
  const visits = (one: Dive) =>
    one.stored.sources.filter(
      ({ kind, fields }) => kind === "ssi" && fields.siteName && plain(fields.siteName) === name,
    );
  return visits(dive)[0] ?? dives.flatMap(visits).find(({ fields }) => isThere(dive, fields));
}

function isThere(dive: DiveFields, visit: DiveFields): boolean {
  const [here, there] = [positionOf(dive), positionOf(visit)];
  if (here && there) return distanceKm(here, there) < SAME_NAME_KM;
  return (
    dive.place !== undefined &&
    visit.place !== undefined &&
    plain(dive.place) === plain(visit.place)
  );
}
