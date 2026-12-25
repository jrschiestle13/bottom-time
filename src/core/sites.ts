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
  /** Its names for comparing, the words of all of them, and those with the words of where it is. */
  names: string[];
  nameWords: string;
  words: string;
};

const MOST = 4;
/** Watches are off by this much at times, and a site can be large. */
const NEAR_KM = 1;
const FAR_KM = 300;
/** Two of the same name further apart than this are two sites. */
export const SAME_KM = 2;

const HEADER = ["name", "place", "country", "latitude", "longitude", "other names"].join("\t");

/** Reads `data/dive-sites/sites.tsv` or `data/noaa-wrecks/wrecks.tsv`. Throws for anything else, such as a page that says it isn't there. */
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
      const all = [siteName, ...others];
      const nameWords = all.map(anyWordsOf).join("");
      return {
        siteName,
        ...(place && { place }),
        ...(country && { country }),
        latitude: Number(latitude),
        longitude: Number(longitude),
        others,
        names: all.map(wordsOf),
        nameWords,
        words: nameWords + anyWordsOf(`${place ?? ""} ${country ?? ""}`),
      };
    });
}

const APOSTROPHES = /['’‘`´ʻʼʾʿ]/g;

const split = (text: string) =>
  ` ${plain(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join(" ")}`;

/**
 * Letters and digits only, each word after one space: "St John's (wreck)" is " st johns wreck". Few people type
 * the apostrophes, least of all those of the Red Sea.
 */
const wordsOf = (text: string) => split(text.replace(APOSTROPHES, ""));

/** Also with the parts apart, to find "L'Escala" by "escala". */
const anyWordsOf = (text: string) => {
  const apart = split(text.replace(APOSTROPHES, " "));
  const together = wordsOf(text);
  return apart === together ? together : together + apart;
};

/**
 * Sites with words that start like each one typed, at least one of them in the name: "blue palau" finds
 * the Blue Corner there. Those called just that come first, then what agrees with the rest of the dive.
 */
export function searchSites(sites: KnownSite[], typed: string, dive: DiveFields): KnownSite[] {
  const words = wordsOf(typed).trim().split(" ");
  if (words.join("").length < 2) return [];
  const query = ` ${words.join(" ")}`;
  const at = positionOf(dive);
  const where = [dive.place, dive.country].flatMap((name) => (name ? wordsOf(name) : []));
  const rank = (site: KnownSite) => {
    const distance = at ? Math.min(distanceKm(at, positionIn(site)), 1000) / 1000 : 1;
    const agrees = where.filter((name) => site.words.includes(name)).length;
    const likeness = site.names.includes(query)
      ? 2
      : site.names.some((name) => name.startsWith(query))
        ? 1
        : 0;
    // Being there says more than being called that.
    return agrees * 3 + (at ? (1 - distance) * 6 : 0) + likeness;
  };
  const found = sites
    .filter(
      (site) =>
        words.every((word) => site.words.includes(` ${word}`)) &&
        words.some((word) => site.nameWords.includes(` ${word}`)),
    )
    .map((site) => ({ site, rank: rank(site) }))
    .sort((a, b) => b.rank - a.rank)
    .map(({ site }) => site);
  return firstOfEach(found);
}

/** The sites around a position, the nearest first, for a dive that came without a name. */
export function sitesNear<Site extends SiteFields>(sites: Site[], at: Position): Site[] {
  const near = sites
    .flatMap((site) => {
      const position = positionOf(site);
      return position ? { site, km: distanceKm(at, position) } : [];
    })
    .filter(({ km }) => km < NEAR_KM)
    .sort((a, b) => a.km - b.km)
    .map(({ site }) => site);
  return firstOfEach(near);
}

export const nameInFull = ({ siteName, place, country }: SiteFields): string =>
  [siteName, place, country].filter(Boolean).join(", ");

/**
 * What to call each in a list. With the other name that was typed, if that is why it was found: "Hin Mu Sang
 * (Shark Point), Phuket". With the position, if there are two in one place or nothing else says where it is.
 */
export function labelsFor(sites: KnownSite[], typed: string): string[] {
  const full = sites.map(nameInFull);
  return sites.map((site, index) => {
    const shown = anyWordsOf(full[index] ?? "");
    const missing = wordsOf(typed)
      .split(" ")
      .filter((word) => word && !shown.includes(` ${word}`));
    const other =
      missing.length > 0 &&
      site.others.find((name) => missing.every((word) => anyWordsOf(name).includes(` ${word}`)));
    const label = other
      ? nameInFull({ ...site, siteName: `${site.siteName} (${other})` })
      : (full[index] ?? "");
    const isAlone = sites.filter((other) => plain(nameInFull(other)) === plain(label)).length < 2;
    return isAlone && (site.place || site.country)
      ? label
      : `${label}, ${site.latitude.toFixed(2)}, ${site.longitude.toFixed(2)}`;
  });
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
  // Bonaire is in the "Caribbean Netherlands" here, and in the "Netherlands" for many.
  const country = wordsOf(dive.country ?? "").trim();
  const isIn = (site: KnownSite) => `${wordsOf(site.country ?? "")} `.includes(` ${country} `);
  // Under another name for the country, nothing can be told from it.
  const isKnown = sites.some(isIn);
  return found.filter((site) =>
    start
      ? distanceKm(start.position, positionIn(site)) < FAR_KM
      : !country || !isKnown || isIn(site),
  );
}

/** Whether one of the sites dived before is this one, and says where it is. */
export const isAmong = (site: KnownSite, own: SiteFields[]): boolean =>
  own.some((other) => {
    const at = positionOf(other);
    return (
      at !== undefined &&
      site.names.includes(wordsOf(other.siteName ?? "")) &&
      distanceKm(at, positionIn(site)) < 5
    );
  });

export const positionIn = ({ longitude, latitude }: KnownSite): Position => [longitude, latitude];

/** Whether this place, by its name, is another country than the site's, or only in others. */
export function isElsewhere(place: string, { country }: SiteFields, sites: KnownSite[]): boolean {
  const here = sites.filter(
    (site) =>
      site.country && [site.place, site.country].some((name) => plain(name ?? "") === plain(place)),
  );
  return Boolean(country) && here.length > 0 && !here.some((site) => site.country === country);
}

/** The first few, and one only of the several entries, buoys or wrecks that can be at one site. */
function firstOfEach<Site extends SiteFields>(sites: Site[]): Site[] {
  const chosen: { site: Site; name: string }[] = [];
  for (const site of sites) {
    if (chosen.length === MOST) break;
    const name = plain(nameInFull(site));
    const at = positionOf(site);
    const isThere = chosen.some((other) => {
      const there = positionOf(other.site);
      return other.name === name && (!at || !there || distanceKm(at, there) < SAME_KM);
    });
    if (!isThere) chosen.push({ site, name });
  }
  return chosen.map(({ site }) => site);
}
