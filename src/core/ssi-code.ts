import type { DiveFields } from "./dive";

/** One decimal if there is one, like the project this format was learned from. */
const degrees = (value: number) => Number(value.toFixed(1));

export type Code = { text: string } | { missing: string[] };

/**
 * A dive as the text that the SSI app reads from a QR code. The format is described in docs/research.md.
 * It has room for a name, which is left empty: the dive goes into the log of whoever scans it.
 */
export function ssiCode(dive: DiveFields): Code {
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
  return { text: ["dive", "noid", ...parts.map(([name, value]) => `${name}:${value}`)].join(";") };
}
