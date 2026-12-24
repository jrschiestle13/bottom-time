import type { DiveFields } from "./dive";

/** What the SSI app can't do without. */
const NEEDED = [
  ["date", "the full date"],
  ["entryTime", "the start time"],
  ["durationSeconds", "the dive time"],
  ["maxDepthMeters", "the depth"],
] as const;

export type Code = { text: string } | { missing: string[] };

/**
 * A dive as the text that the SSI app reads from a QR code. The format is described in docs/research.md.
 * It has room for a name, which is left empty: the dive goes into the log of whoever scans it.
 */
export function ssiCode(dive: DiveFields): Code {
  const { entryTime, durationSeconds, maxDepthMeters } = dive;
  // A date can be as little as a year.
  const date = dive.date?.length === 10 ? dive.date : undefined;
  if (!date || !entryTime || !durationSeconds || !maxDepthMeters) {
    const have: Record<string, unknown> = { ...dive, date };
    return { missing: NEEDED.filter(([key]) => !have[key]).map(([, name]) => name) };
  }
  const { minWaterTempCelsius: coldest, maxWaterTempCelsius: warmest } = dive;
  const parts: [name: string, value: string | number][] = [
    ["dive_type", 0],
    ["divetime", Math.max(1, Math.round(durationSeconds / 60))],
    // As it was on the clock at the dive site, wherever the code is made.
    ["datetime", `${date}${entryTime}`.replace(/\D/g, "")],
    ["depth_m", maxDepthMeters.toFixed(1)],
    ["user_firstname", ""],
    ["user_lastname", ""],
  ];
  if (coldest !== undefined) parts.push(["watertemp_c", Math.round(coldest)]);
  if (warmest !== undefined) parts.push(["watertemp_max_c", Math.round(warmest)]);
  return { text: ["dive", "noid", ...parts.map(([name, value]) => `${name}:${value}`)].join(";") };
}
