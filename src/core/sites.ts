import type { DiveFields } from "./dive";
import { plain } from "./logbook";
import { distanceKm, type Position, positionOf, type SiteFields, type Unplaced } from "./places";

/** A site from the database of dive sites that comes with the app. */
export type KnownSite = SiteFields & {
  siteName: string;
  latitude: number;
  longitude: number;
  /** What else it is called. */
  others: string[];
  /** Its names, and names with where it is, for comparing. */
  names: string[];
  words: string;
};

const MOST = 4;
/** Watches are off by this much at times, and a site can be large. */
const NEAR_KM = 1;
const FAR_KM = 300;

const HEADER = ["name", "place", "country", "latitude", "longitude", "other names"].join("\t");

/** Reads `data/dive-sites/sites.tsv`. Throws for anything else, such as a page that says it isn't there. */
export function readSites(table: string): KnownSite[] {
  const lines = table.split("\n");
  const header = lines.indexOf(HEADER);
  if (header === -1) throw new Error("This is not the table of dive sites.");
  return lines
    .slice(header + 1)
    .filter(Boolean)
    .map((line) => {
      const [siteName = "", place, country, latitude, longitude, called = ""] = line.split("\t");
      const others = called.split("|").filter(Boolean);
      const names = [siteName, ...others].map(plain);
      return {
        siteName,
        ...(place && { place }),
        ...(country && { country }),
        latitude: Number(latitude),
        longitude: Number(longitude),
        others,
        names,
        words: wordsOf([...names, plain(place ?? ""), plain(country ?? "")].join(" ")),
      };
    });
}

/** Letters and digits only, each word after one space: "SS Thistlegorm (wreck)" is " ss thistlegorm wreck". */
const wordsOf = (text: string) =>
  ` ${plain(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ")}`;

/**
 * Sites with words that start like each one typed, at least one of them in the name: "blue palau" finds
 * the Blue Corner there. Those called just that come first, then what agrees with the rest of the dive.
 */
export function searchSites(sites: KnownSite[], typed: string, dive: DiveFields): KnownSite[] {
  const words = wordsOf(typed).trim().split(" ");
  if (words.join("").length < 2) return [];
  const query = words.join(" ");
  const at = positionOf(dive);
  const where = [dive.place, dive.country].flatMap((name) => (name ? plain(name) : []));
  const rank = (site: KnownSite) => {
    const names = site.names.map((name) => wordsOf(name).trim());
    const distance = at ? Math.min(distanceKm(at, positionIn(site)), 1000) / 1000 : 1;
    const agrees = where.filter((name) => site.words.includes(` ${name}`)).length;
    const likeness = names.includes(query)
      ? 2
      : names.some((name) => name.startsWith(query))
        ? 1
        : 0;
    // Being there says more than being called that.
    return agrees * 3 + (at ? (1 - distance) * 6 : 0) + likeness;
  };
  return sites
    .filter(
      (site) =>
        words.every((word) => site.words.includes(` ${word}`)) &&
        site.names.some((name) => words.some((word) => wordsOf(name).includes(` ${word}`))),
    )
    .map((site) => ({ site, rank: rank(site) }))
    .sort((a, b) => b.rank - a.rank)
    .map(({ site }) => site)
    .filter(isFirstOfItsName)
    .slice(0, MOST);
}

/** The sites around a position, the nearest first, for a dive that came without a name. */
export function sitesNear<Site extends SiteFields>(sites: Site[], at: Position): Site[] {
  return sites
    .flatMap((site) => {
      const position = positionOf(site);
      return position ? { site, km: distanceKm(at, position) } : [];
    })
    .filter(({ km }) => km < NEAR_KM)
    .sort((a, b) => a.km - b.km)
    .map(({ site }) => site)
    .filter(isFirstOfItsName)
    .slice(0, MOST);
}

export const nameInFull = ({ siteName, place, country }: SiteFields): string =>
  [siteName, place, country].filter(Boolean).join(", ");

/** With the other name that was typed, if that is why it was found: "Hin Mu Sang (Shark Point), Phuket". */
export function nameAsTyped(site: KnownSite, typed: string): string {
  const shown = wordsOf(nameInFull(site));
  const missing = wordsOf(typed)
    .trim()
    .split(" ")
    .filter((word) => !shown.includes(` ${word}`));
  const other =
    missing.length > 0 &&
    site.others.find((name) => missing.every((word) => wordsOf(name).includes(` ${word}`)));
  return nameInFull(other ? { ...site, siteName: `${site.siteName} (${other})` } : site);
}

/** Where the database has the site of these dives, by its name. In another part of the world it is another one. */
export function whereabouts(sites: KnownSite[], { name, start, dives }: Unplaced): KnownSite[] {
  const [dive] = dives;
  if (!name || !dive || (start && start.from !== "area")) return [];
  const [longitude, latitude] = start?.position ?? [];
  const found = searchSites(sites, name, {
    ...dive,
    ...(latitude !== undefined && longitude !== undefined && { latitude, longitude }),
  });
  // Under another name for the country, nothing can be told from it.
  const country = plain(dive.country ?? "");
  const isKnown = sites.some((site) => plain(site.country ?? "") === country);
  return found.filter((site) =>
    start
      ? distanceKm(start.position, positionIn(site)) < FAR_KM
      : !country || !isKnown || plain(site.country ?? "") === country,
  );
}

/** Whether one of the sites dived before is this one, and says where it is. */
export const isAmong = (site: KnownSite, own: SiteFields[]): boolean =>
  own.some((other) => {
    const at = positionOf(other);
    return (
      at !== undefined &&
      site.names.includes(plain(other.siteName ?? "")) &&
      distanceKm(at, positionIn(site)) < 5
    );
  });

export const positionIn = ({ longitude, latitude }: KnownSite): Position => [longitude, latitude];

/** Several entries, buoys or wrecks can have one name. In a list they would all read the same. */
function isFirstOfItsName(site: SiteFields, index: number, sites: SiteFields[]): boolean {
  const read = ({ siteName, place, country }: SiteFields) =>
    [siteName, place, country].map((name) => plain(name ?? "")).join("/");
  return sites.findIndex((other) => read(other) === read(site)) === index;
}
