import type { Dive, DiveFields } from "./dive";
import { oldestFirst, placeOf, plain } from "./logbook";

/** Longitude first, as map libraries want it. */
export type Position = [longitude: number, latitude: number];

/** Dives at one spot. */
export interface Site {
  key: string;
  name: string | undefined;
  position: Position;
  dives: Dive[];
}

/** An area that was dived, such as an island. */
export interface Place {
  key: string;
  name: string | undefined;
  /** That of its most central dive. Undefined if none has a position. */
  position: Position | undefined;
  /** Newest first. */
  dives: Dive[];
  sites: Site[];
}

/** A dive with no place joins the nearest one, if that is closer than this. */
const SAME_PLACE_KM = 50;
/** Two dives are at the same site if they have the same name or none, and are closer than this. */
const SAME_SITE_KM = 0.3;

export function positionOf({ longitude, latitude }: Dive): Position | undefined {
  return longitude === undefined || latitude === undefined ? undefined : [longitude, latitude];
}

const radians = (degrees: number) => (degrees * Math.PI) / 180;

export function distanceKm([lon1, lat1]: Position, [lon2, lat2]: Position): number {
  const half = (degrees: number) => Math.sin(radians(degrees) / 2) ** 2;
  const across = Math.cos(radians(lat1)) * Math.cos(radians(lat2)) * half(lon2 - lon1);
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(half(lat2 - lat1) + across)));
}

/** The middle on the globe, so that Fiji's two sides of the date line don't meet in Africa. */
export function middleOf(positions: Position[]): Position | undefined {
  let [x, y, z] = [0, 0, 0];
  for (const [lon, lat] of positions) {
    x += Math.cos(radians(lat)) * Math.cos(radians(lon));
    y += Math.cos(radians(lat)) * Math.sin(radians(lon));
    z += Math.sin(radians(lat));
  }
  if (positions.length === 0) return undefined;
  const degrees = (angle: number) => (angle * 180) / Math.PI;
  return [degrees(Math.atan2(y, x)), degrees(Math.atan2(z, Math.hypot(x, y)))];
}

/** Also if either has none, since many logs leave it out. */
function sameCountry({ country }: Dive, dives: Dive[]): boolean {
  const other = dives.find((dive) => dive.country)?.country;
  return !country || !other || plain(country) === plain(other);
}

function isNear(dive: Dive, dives: Dive[]): boolean {
  const position = positionOf(dive);
  return (
    position !== undefined &&
    positionsOf(dives).some((other) => distanceKm(position, other) < SAME_PLACE_KM)
  );
}

/** Every dive under its place, the most recently dived place first. */
export function groupByPlace(dives: Dive[]): Place[] {
  const newest = oldestFirst(dives).toReversed();
  const groups: { key: string; name: string | undefined; dives: Dive[] }[] = [];
  for (const dive of newest) {
    const name = placeOf(dive);
    if (name === undefined) continue;
    const group = groups.find(
      (other) =>
        plain(other.name ?? "") === plain(name) &&
        (sameCountry(dive, other.dives) || isNear(dive, other.dives)),
    );
    if (group) {
      group.dives.push(dive);
      continue;
    }
    const taken = groups.some((other) => other.key === name);
    groups.push({ key: taken ? `${name}/${dive.id}` : name, name, dives: [dive] });
  }
  // There is a Santa Maria in the Azores and one in Cape Verde.
  const names = groups.map(({ name = "" }) => plain(name));
  for (const group of groups) {
    const name = plain(group.name ?? "");
    const country = group.dives.find((dive) => dive.country)?.country;
    if (country && names.filter((other) => other === name).length > 1) {
      group.name = `${group.name}, ${country}`;
    }
  }

  // A watch gives a position but no name.
  const nowhere: Dive[] = [];
  const spots = groups.map((group) => ({ group, positions: positionsOf(group.dives) }));
  for (const dive of newest) {
    if (placeOf(dive) !== undefined) continue;
    const position = positionOf(dive);
    if (!position) {
      nowhere.push(dive);
      continue;
    }
    const near = spots
      .map(({ group, positions }) => ({
        group,
        km: Math.min(...positions.map((other) => distanceKm(position, other))),
      }))
      .sort((a, b) => a.km - b.km)[0];
    if (near && near.km < SAME_PLACE_KM) {
      near.group.dives.push(dive);
      continue;
    }
    const group = { key: `near ${dive.id}`, name: dive.siteName, dives: [dive] };
    groups.push(group);
    spots.push({ group, positions: [position] });
  }

  const order = new Map(newest.map((dive, index) => [dive.id, index]));
  const rank = (dive: Dive | undefined) => (dive && order.get(dive.id)) ?? 0;
  const places = groups
    .map(({ key, name, dives }): Place => {
      const sorted = dives.toSorted((a, b) => rank(a) - rank(b));
      const sites = sitesOf(sorted);
      return { key, name, position: mostCentral(positionsOf(dives)), dives: sorted, sites };
    })
    .sort((a, b) => rank(a.dives[0]) - rank(b.dives[0]));
  if (nowhere.length > 0) {
    places.push({
      key: "nowhere",
      name: undefined,
      position: undefined,
      dives: nowhere,
      sites: [],
    });
  }
  return places;
}

/** Not the middle itself: that of a place as large as a country can be where nobody dived. */
function mostCentral(positions: Position[]): Position | undefined {
  const middle = middleOf(positions);
  if (!middle) return undefined;
  const from = (position: Position) => distanceKm(position, middle);
  return positions.reduce((best, other) => (from(other) < from(best) ? other : best));
}

const positionsOf = (dives: Dive[]) =>
  dives.map(positionOf).filter((position) => position !== undefined);

function sitesOf(dives: Dive[]): Site[] {
  const sites: Site[] = [];
  for (const dive of dives) {
    const position = positionOf(dive);
    if (!position) continue;
    const typed = dive.siteName && plain(dive.siteName);
    const same = sites.find(
      ({ name, position: other }) =>
        (name === undefined || typed === undefined || plain(name) === typed) &&
        distanceKm(position, other) < SAME_SITE_KM,
    );
    if (same) {
      same.name ??= dive.siteName;
      same.dives.push(dive);
    } else {
      sites.push({ key: dive.id, name: dive.siteName, position, dives: [dive] });
    }
  }
  return sites;
}

/** Dives that get a position together, because they were at the same site. */
export interface Unplaced {
  name: string | undefined;
  place: string | undefined;
  dives: Dive[];
  /** Where to start looking, and how sure that is: the site itself, or only the area. */
  start: { position: Position; exact: boolean } | undefined;
}

const sameSite = (a: Dive, b: Dive) =>
  a.siteName !== undefined &&
  b.siteName !== undefined &&
  plain(a.siteName) === plain(b.siteName) &&
  placeOf(a) === placeOf(b);

/** One dive with the others at its site that have no position either. */
export function toPlace(dive: Dive, dives: Dive[]): Unplaced {
  const others = dives.filter((other) => other.id !== dive.id);
  const own = positionOf(dive);
  const known = others.find((other) => sameSite(dive, other) && positionOf(other));
  const position = own ?? (known && positionOf(known));
  const place = placeOf(dive);
  const area =
    place === undefined
      ? undefined
      : middleOf(positionsOf(others.filter((other) => placeOf(other) === place)));
  const start = position ? { position, exact: true } : area && { position: area, exact: false };
  return {
    name: dive.siteName,
    place,
    dives: [dive, ...others.filter((other) => sameSite(dive, other) && !positionOf(other))],
    start,
  };
}

/** Everything that isn't on the map yet, a site at a time, the most recently dived first. */
export function unplaced(dives: Dive[]): Unplaced[] {
  const groups: Unplaced[] = [];
  for (const dive of oldestFirst(dives).toReversed()) {
    if (positionOf(dive) || groups.some((group) => group.dives.includes(dive))) continue;
    groups.push(toPlace(dive, dives));
  }
  return groups;
}

type SiteFields = Pick<DiveFields, "siteName" | "place" | "country" | "latitude" | "longitude">;

/** Sites dived before whose name has a word starting with what was typed, the latest first. */
export function knownSites(dives: Dive[], typed: string): SiteFields[] {
  const query = plain(typed.trim());
  if (query.length < 2) return [];
  const found: Dive[] = [];
  for (const dive of oldestFirst(dives).toReversed()) {
    if (dive.siteName === undefined || !` ${plain(dive.siteName)}`.includes(` ${query}`)) continue;
    const same = found.findIndex((other) => sameSite(dive, other));
    const other = found[same];
    if (!other) found.push(dive);
    // One that is on the map says more.
    else if (!positionOf(other) && positionOf(dive)) found[same] = dive;
  }
  return found.slice(0, 4).map(({ siteName, place, country, latitude, longitude }) => ({
    ...(siteName !== undefined && { siteName }),
    ...(place !== undefined && { place }),
    ...(country !== undefined && { country }),
    ...(latitude !== undefined && longitude !== undefined && { latitude, longitude }),
  }));
}
