import type { Dive } from "./dive";
import { plain } from "./logbook";
import { distanceKm, positionOf, SAME_SITE_KM } from "./places";
import { valueAt } from "./profile";
import type { Series } from "./source";

/**
 * Writes the log in UDDF, which many other dive programs read. Much of what is kept here isn't in it,
 * so it is no backup.
 *
 * Dives are added one at a time, so that nobody has to hold all their readings at once.
 */
export class UddfWriter {
  private readonly sites = new Shared("site");
  /** The first dive at each site. */
  private readonly firsts: Dive[] = [];
  private readonly mixes = new Shared("mix");
  private readonly dives: string[] = [];

  /**
   * UDDF insists on the day, time, greatest depth and duration. A dive without one of those is left out,
   * because anything put there would be made up. Says whether it was added.
   */
  add(dive: Dive, series?: Series): boolean {
    if (!isComplete(dive)) return false;
    let first = this.firsts.find((other) => isSameSite(dive, other));
    if (!first) {
      first = dive;
      this.firsts.push(dive);
    }
    const site = siteOf(first);
    const link = site && this.sites.link(site);
    this.dives.push(children([writeDive(dive, series, link, this.mixes)]));
    return true;
  }

  /** The file, in parts: as one text it could be longer than a browser can hold. */
  finish(now: Date): string[] {
    const { sites, mixes, dives } = this;
    return [
      '<?xml version="1.0" encoding="UTF-8"?>\n',
      '<uddf xmlns="http://www.streit.cc/uddf/3.2/" version="3.2.3">',
      children([
        branch("generator", [
          leaf("name", "Bottom Time"),
          leaf("type", "logbook"),
          leaf("datetime", now.toISOString()),
        ]),
        branch("divesite", sites.all),
        branch("gasdefinitions", mixes.all),
      ]),
      // It can't be empty.
      ...(dives.length > 0 ? ["<profiledata>", ...dives, "</profiledata>"] : []),
      "</uddf>\n",
    ];
  }
}

type Complete = Dive &
  Required<Pick<Dive, "date" | "entryTime" | "maxDepthMeters" | "durationSeconds">>;

const isComplete = (dive: Dive): dive is Complete =>
  dive.date?.length === 10 &&
  // UDDF has no year 0, and one such date would make the whole file invalid.
  !dive.date.startsWith("0000") &&
  dive.entryTime !== undefined &&
  dive.maxDepthMeters !== undefined &&
  dive.durationSeconds !== undefined;

/**
 * A site has one position there, but a watch gives each dive its own. A dive with a position and one
 * without never share a site, as the second would seem to have been there.
 */
function isSameSite(dive: Dive, other: Dive): boolean {
  const isSame = (field: "siteName" | "place" | "country") =>
    plain(dive[field] ?? "") === plain(other[field] ?? "");
  const [here, there] = [positionOf(dive), positionOf(other)];
  return (
    isSame("siteName") &&
    isSame("place") &&
    isSame("country") &&
    (here && there ? distanceKm(here, there) < SAME_SITE_KM : here === there)
  );
}

/** The elements are in the order the schema asks for. */
function writeDive(
  dive: Complete,
  series: Series | undefined,
  site: string | undefined,
  mixes: Shared,
) {
  const { date, entryTime, maxDepthMeters, durationSeconds } = dive;
  const { tanks = [], notes, weightKilograms, minWaterTempCelsius: coldest } = dive;
  return branch(
    "repetitiongroup",
    [
      branch(
        "dive",
        [
          branch("informationbeforedive", [
            site,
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
            leaf("current", dive.current && CURRENTS[dive.current]),
            branch("notes", [leaf("para", notes)]),
            // Out of 10 there, and out of 5 here.
            branch("rating", [leaf("ratingvalue", dive.rating && dive.rating * 2)]),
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

const CURRENTS = {
  none: "no-current",
  light: "mild-current",
  moderate: "moderate-current",
  strong: "hard-current",
};

function siteOf(dive: Dive): string | undefined {
  const { siteName, place, country } = dive;
  const position = positionOf(dive);
  const [longitude, latitude] = position ?? [];
  const name = siteName ?? place ?? country ?? (position ? `${latitude}, ${longitude}` : undefined);
  if (name === undefined) return undefined;
  return children([
    leaf("name", name),
    branch("geography", [
      // This is required, so the name stands in when there is only a position beside it.
      (place ?? country ?? position) && leaf("location", place ?? country ?? name),
      branch("address", [leaf("country", country)]),
      leaf("latitude", latitude),
      leaf("longitude", longitude),
    ]),
  ]);
}

function mixOf(oxygenPercent: number): string {
  const name = oxygenPercent === 21 ? "Air" : `${oxygenPercent}% oxygen`;
  return children([leaf("name", name), leaf("o2", rounded(oxygenPercent / 100))]);
}

function waypointsOf({ depthMeters, temperatureCelsius, tankBar = [] }: Series = {}) {
  // They are read at other moments than the depth, so the ones around it are used, as on the dive's page.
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

/** An element around a value. Left out if there is none, or if it is too large to be real. */
function leaf(name: string, value: string | number | undefined) {
  if (value === undefined || (typeof value === "number" && !Number.isFinite(value)))
    return undefined;
  // Characters that XML has no way to write are dropped, or no program could open the file.
  const text = String(value)
    .replace(/[^\t\n\r\u{20}-\u{D7FF}\u{E000}-\u{FFFD}\u{10000}-\u{10FFFF}]/gu, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;");
  return `<${name}>${text}</${name}>`;
}
