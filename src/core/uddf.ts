import type { Dive } from "./dive";
import { valueAt } from "./profile";
import type { Series } from "./source";

/**
 * The log in UDDF, which many other dive programs read. It has no place for much of what is kept here,
 * so it is no backup.
 *
 * UDDF insists on the day, time, greatest depth and duration. A dive without one of those is left out,
 * because anything put there would be made up. Returns no content if that leaves none.
 */
export function writeUddf(
  log: { dive: Dive; series?: Series }[],
  now: Date,
): { content?: string; dives: number } {
  const sites = new Shared("site");
  const mixes = new Shared("mix");
  const dives = log.flatMap(({ dive, series }) => writeDive(dive, series, sites, mixes) ?? []);
  if (dives.length === 0) return { dives: 0 };
  const uddf = branch(
    "uddf",
    [
      branch("generator", [
        leaf("name", "Bottom Time"),
        leaf("type", "logbook"),
        leaf("datetime", now.toISOString()),
      ]),
      branch("divesite", sites.all),
      branch("gasdefinitions", mixes.all),
      branch("profiledata", dives),
    ],
    { xmlns: "http://www.streit.cc/uddf/3.2/", version: "3.2.3" },
  );
  return { content: `<?xml version="1.0" encoding="UTF-8"?>\n${uddf}\n`, dives: dives.length };
}

/** The elements are in the order the schema asks for. */
function writeDive(dive: Dive, series: Series | undefined, sites: Shared, mixes: Shared) {
  const { date, entryTime, maxDepthMeters, durationSeconds } = dive;
  if (date?.length !== 10 || !entryTime) return undefined;
  if (maxDepthMeters === undefined || durationSeconds === undefined) return undefined;
  const { tanks = [], notes, weightKilograms, minWaterTempCelsius: coldest } = dive;
  const site = siteOf(dive);
  return branch(
    "repetitiongroup",
    [
      branch(
        "dive",
        [
          branch("informationbeforedive", [
            site && sites.link(site),
            leaf("divenumber", dive.diveNumber),
            // Local to the site, and without the offset, which some programs would convert with.
            leaf("datetime", `${date}T${entryTime}:00`),
            leaf("airtemperature", kelvin(dive.airTempCelsius)),
            branch("equipmentused", [leaf("leadquantity", weightKilograms)]),
          ]),
          ...tanks.map(({ oxygenPercent, volumeLiters, startBar, endBar }) =>
            // It can't be written without a starting pressure.
            startBar === undefined
              ? undefined
              : branch("tankdata", [
                  oxygenPercent !== undefined && mixes.link(mixOf(oxygenPercent)),
                  leaf("tankvolume", volumeLiters && rounded(volumeLiters / 1000)),
                  leaf("tankpressurebegin", pascal(startBar)),
                  leaf("tankpressureend", pascal(endBar)),
                ]),
          ),
          branch("samples", waypointsOf(series)),
          branch("informationafterdive", [
            leaf("lowesttemperature", kelvin(coldest)),
            leaf("greatestdepth", maxDepthMeters),
            leaf("visibility", dive.visibilityMeters),
            branch("notes", notes ? [leaf("para", notes)] : []),
            leaf("diveduration", durationSeconds),
            leaf("averagedepth", dive.avgDepthMeters),
          ]),
        ],
        { id: `dive-${dive.id}` },
      ),
    ],
    // Dives in one group would be said to follow each other closely.
    { id: `group-${dive.id}` },
  );
}

function siteOf({ siteName, place, country, latitude, longitude }: Dive): string | undefined {
  const hasPosition = latitude !== undefined && longitude !== undefined;
  const name =
    siteName ?? place ?? country ?? (hasPosition ? `${latitude}, ${longitude}` : undefined);
  if (name === undefined) return undefined;
  return children([
    leaf("name", name),
    branch("geography", [
      // This is required, so the name stands in when there is only a position beside it.
      (place ?? country ?? hasPosition) && leaf("location", place ?? country ?? name),
      branch("address", [leaf("country", country)]),
      hasPosition && leaf("latitude", latitude),
      hasPosition && leaf("longitude", longitude),
    ]),
  ]);
}

function mixOf(oxygenPercent: number): string {
  const name = oxygenPercent === 21 ? "Air" : `${oxygenPercent}% oxygen`;
  return children([leaf("name", name), leaf("o2", rounded(oxygenPercent / 100))]);
}

function waypointsOf({ depthMeters, temperatureCelsius, tankBar = [] }: Series = {}) {
  // UDDF tells tanks apart in a way that needs far more to be written.
  const pressure = tankBar.length === 1 ? tankBar[0] : undefined;
  return (depthMeters?.seconds ?? []).map((second, index) =>
    branch("waypoint", [
      leaf("depth", depthMeters?.values[index]),
      leaf("divetime", second),
      leaf("tankpressure", pascal(pressure && valueAt(pressure, second))),
      leaf("temperature", kelvin(temperatureCelsius && valueAt(temperatureCelsius, second))),
    ]),
  );
}

const rounded = (value: number) => Math.round(value * 100_000) / 100_000;
const kelvin = (celsius: number | undefined) =>
  celsius === undefined ? undefined : Math.round((celsius + 273.15) * 100) / 100;
const pascal = (bar: number | undefined) =>
  bar === undefined ? undefined : Math.round(bar * 100_000);

/** Things several dives point to, each written once. */
class Shared {
  private readonly ids = new Map<string, string>();
  constructor(private readonly name: string) {}

  link(content: string): string {
    const id = this.ids.get(content) ?? `${this.name}-${this.ids.size + 1}`;
    this.ids.set(content, id);
    return `<link ref="${id}"/>`;
  }

  get all(): string[] {
    return [...this.ids].map(
      ([content, id]) => `<${this.name} id="${id}">${content}</${this.name}>`,
    );
  }
}

type Child = string | false | undefined;

const children = (list: Child[]) => list.filter(Boolean).join("");

/** An element around others. Left out if there are none. */
function branch(name: string, list: Child[], attributes: Record<string, string> = {}) {
  const content = children(list);
  if (!content) return undefined;
  const given = Object.entries(attributes).map(([key, value]) => ` ${key}="${value}"`);
  return `<${name}${given.join("")}>${content}</${name}>`;
}

/** An element around a value. Left out if there is none. */
function leaf(name: string, value: string | number | undefined) {
  if (value === undefined) return undefined;
  // Characters that XML has no way to write are dropped, or no program could open the file.
  const text = String(value)
    .replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<${name}>${text}</${name}>`;
}
