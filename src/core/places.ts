import type { Dive, DiveFields } from "./dive";
import { oldestFirst, placeOf, plain } from "./logbook";
import { answersOf } from "./match";
import type { Members, PlaceGroup } from "./place-groups";

/** Longitude first, as map libraries want it. */
export type Position = [longitude: number, latitude: number];

/** To about a metre. No satellite fix is finer. */
export const roundDegrees = (degrees: number) => Number(degrees.toFixed(5));

/** Dives at one spot. */
export interface Site {
  key: string;
  name: string | undefined;
  position: Position;
  dives: Dive[];
}

/** Dives at one place as they are recorded. */
export interface Part {
  key: string;
  name: string | undefined;
  /** What the dives call it. Undefined if none of them does. */
  recorded: Recorded | undefined;
  /** Newest first. */
  dives: Dive[];
}
type Recorded = Members["places"][number];

/** An area that was dived, such as an island. */
export interface Place {
  key: string;
  name: string | undefined;
  /** The id of the group it is, if the diver gave it a name of their own. */
  group: string | undefined;
  /** What a group puts together. Otherwise only itself. */
  parts: Part[];
  /** That of its most central dive. Undefined if none has a position. */
  position: Position | undefined;
  /** Newest first. */
  dives: Dive[];
  sites: Site[];
}

/**
 * A dive with no place joins the nearest one, if that is closer than this. What was entered for a dive is offered no further
 * either. */
export const SAME_PLACE_KM = 50;
/** How many days before or after still count as the same trip. */
export const TRIP_DAYS = 3;
/** Two dives are at the same site if they have the same name or none, and are closer than this. */
export const SAME_SITE_KM = 0.3;

export function positionOf({
  longitude,
  latitude,
}: Pick<DiveFields, "longitude" | "latitude">): Position | undefined {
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

/** Whether these dives are at a recorded place. A country that one side doesn't give doesn't count against it. */
export function isRecordedAs(
  { recorded, dives }: { recorded?: Recorded | undefined; dives: Dive[] },
  { name, country }: Recorded,
): boolean {
  if (!recorded || plain(recorded.name) !== plain(name)) return false;
  const countries = dives.flatMap((dive) => dive.country ?? []);
  return (
    !country || countries.length === 0 || countries.some((other) => plain(other) === plain(country))
  );
}

/** Every dive under its place, or the group that place is in, the most recently dived place first. */
export function groupByPlace(dives: Dive[], named: PlaceGroup[] = []): Place[] {
  const newest = oldestFirst(dives).toReversed();
  const groups: {
    key: string;
    name: string | undefined;
    plainName?: string;
    recorded?: Recorded;
    dives: Dive[];
    /** The group these dives are in one by one. */
    of?: PlaceGroup;
  }[] = [];
  for (const dive of newest) {
    const name = placeOf(dive);
    if (name === undefined) continue;
    const plainName = plain(name);
    const group = groups.find(
      (other) =>
        other.plainName === plainName &&
        (sameCountry(dive, other.dives) || isNear(dive, other.dives)),
    );
    if (group) {
      group.dives.push(dive);
      continue;
    }
    const taken = groups.some((other) => other.key === name);
    groups.push({ key: taken ? `${name}/${dive.id}` : name, name, plainName, dives: [dive] });
  }
  // There is a Santa Maria in the Azores and one in Cape Verde.
  const times = new Map<string | undefined, number>();
  for (const { plainName } of groups) times.set(plainName, (times.get(plainName) ?? 0) + 1);
  for (const group of groups) {
    const country = group.dives.find((dive) => dive.country)?.country;
    if (group.name) group.recorded = { name: group.name, ...(country && { country }) };
    if (country && (times.get(group.plainName) ?? 0) > 1) {
      group.name = `${group.name}, ${country}`;
    }
  }

  // A dive that names no place can be in a group by itself. That comes before the places around it.
  const byId = new Map(named.flatMap((group) => group.dives.map((id) => [id, group] as const)));
  const inGroup = new Map<Dive, PlaceGroup>();
  if (byId.size > 0) {
    for (const dive of newest) {
      if (placeOf(dive) !== undefined) continue;
      const id = idsOf(dive).find((one) => byId.has(one));
      const group = id && byId.get(id);
      if (group) inGroup.set(dive, group);
    }
  }
  const isLeft = (dive: Dive) => placeOf(dive) === undefined && !inGroup.has(dive);
  for (const group of named) {
    const own = newest.filter((dive) => inGroup.get(dive) === group);
    if (own.length === 0) continue;
    const name = own.find((dive) => dive.siteName)?.siteName;
    groups.push({ key: `in ${group.id}`, name, dives: own, of: group });
  }

  // A watch gives a position but no name.
  const nowhere: Dive[] = [];
  const groupOf = groupFinder(named);
  const spots = groups.map((group) => {
    const keptOut = new Set((group.of ?? groupOf(group))?.apart.dives);
    return { group, positions: positionsOf(group.dives), keptOut };
  });
  for (const dive of newest) {
    if (!isLeft(dive)) continue;
    const position = positionOf(dive);
    if (!position) {
      nowhere.push(dive);
      continue;
    }
    const near = spots
      .filter(({ keptOut }) => keptOut.size === 0 || !idsOf(dive).some((id) => keptOut.has(id)))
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
    spots.push({ group, positions: [position], keptOut: new Set() });
  }

  const order = new Map(newest.map((dive, index) => [dive.id, index]));
  const rank = (dive: Dive | undefined) => (dive && order.get(dive.id)) ?? 0;
  const sorted = (dives: Dive[]) => dives.toSorted((a, b) => rank(a) - rank(b));
  const placed = new Map<string, Omit<Place, "position" | "sites" | "dives">>();
  for (const { key, name, recorded, dives, of } of groups) {
    const part: Part = { key, name, recorded, dives: sorted(dives) };
    const group = of ?? groupOf(part);
    const id = group?.id ?? key;
    const place = placed.get(id) ?? {
      key: id,
      name: group?.name ?? name,
      group: group?.id,
      parts: [],
    };
    place.parts.push(part);
    placed.set(id, place);
  }
  const places = [...placed.values()]
    .map((place): Place => {
      const all = sorted(place.parts.flatMap(({ dives }) => dives));
      return { ...place, position: mostCentral(positionsOf(all)), dives: all, sites: sitesOf(all) };
    })
    .sort((a, b) => rank(a.dives[0]) - rank(b.dives[0]));
  if (nowhere.length > 0) {
    const part = { key: "nowhere", name: undefined, recorded: undefined, dives: nowhere };
    places.push({ ...part, group: undefined, parts: [part], position: undefined, sites: [] });
  }
  return places;
}

/** The dive's own id, and those of the dives that were combined into it. */
export const idsOf = ({ stored }: Dive): string[] => [...answersOf(stored).ids];

/** Finds the group that a recorded place is in. One that says the country goes first. */
function groupFinder(
  groups: PlaceGroup[],
): (part: { recorded?: Recorded | undefined; dives: Dive[] }) => PlaceGroup | undefined {
  const byName = new Map<string, { group: PlaceGroup; place: Recorded }[]>();
  for (const group of groups) {
    for (const place of group.places) {
      const name = plain(place.name);
      const known = byName.get(name);
      if (known) known.push({ group, place });
      else byName.set(name, [{ group, place }]);
    }
  }
  return (part) => {
    const fits = (part.recorded && byName.get(plain(part.recorded.name)))?.filter(({ place }) =>
      isRecordedAs(part, place),
    );
    return (fits?.find(({ place }) => place.country) ?? fits?.[0])?.group;
  };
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
  /** Newest first. */
  dives: Dive[];
  /** Where to start looking, and whose position that is: the dive's own, its site's or only its area's. */
  start: { position: Position; from: "dive" | "site" | "area" } | undefined;
}

/**
 * The dives with the same site name at the same place, as far as they say where that is. A dive that
 * doesn't name its country joins the others only if they are all in one.
 */
function bySite(dives: Dive[]): Dive[][] {
  const sites = new Map<string, Dive[][]>();
  const isVague = ({ country }: Dive) => !country;
  for (const dive of [...dives.filter((dive) => !isVague(dive)), ...dives.filter(isVague)]) {
    if (dive.siteName === undefined) continue;
    const key = `${plain(dive.siteName)}/${plain(dive.place ?? "")}`;
    const alike = sites.get(key) ?? [];
    sites.set(key, alike);
    const fits = alike.filter((others) => sameCountry(dive, others));
    if (fits.length === 1) fits[0]?.push(dive);
    else alike.push([dive]);
  }
  // As they came, by the first dive at each.
  const order = new Map(dives.map((dive, index) => [dive, index]));
  const rank = (dive: Dive | undefined) => (dive && order.get(dive)) ?? 0;
  return [...sites.values()]
    .flat()
    .map((site) => site.sort((a, b) => rank(a) - rank(b)))
    .sort(([a], [b]) => rank(a) - rank(b));
}

/** What can be placed, a site at a time, and where to start looking for each. */
function toPlace(dives: Dive[], isWanted: (dive: Dive) => boolean): Unplaced[] {
  const newest = oldestFirst(dives).toReversed();
  const siteOf = new Map(bySite(newest).flatMap((site) => site.map((dive) => [dive, site])));
  const areaOf = new Map(
    groupByPlace(dives).flatMap(({ dives, position }) => dives.map((dive) => [dive, position])),
  );
  const done = new Set<Dive>();
  return newest.filter(isWanted).flatMap((dive) => {
    if (done.has(dive)) return [];
    const place = placeOf(dive);
    // A country can have many a "House Reef", so that alone doesn't make them one.
    const site = (dive.place !== undefined && siteOf.get(dive)) || [dive];
    const together = site.filter(isWanted);
    for (const other of together) done.add(other);
    const own = positionOf(dive);
    const [known] = positionsOf(site);
    const area = areaOf.get(dive);
    const start = own
      ? { position: own, from: "dive" as const }
      : known
        ? { position: known, from: "site" as const }
        : area && { position: area, from: "area" as const };
    return { name: dive.siteName, place, dives: together, start };
  });
}

/** One dive, whether or not it is on the map. */
export const toPlaceOne = (id: string, dives: Dive[]): Unplaced | undefined =>
  toPlace(dives, (dive) => dive.id === id)[0];

/** Everything that isn't on the map yet, a site at a time, the most recently dived first. */
export const unplaced = (dives: Dive[]): Unplaced[] => toPlace(dives, (dive) => !positionOf(dive));

/** Where a site is, as far as a dive there says. */
export type SiteFields = Pick<
  DiveFields,
  "siteName" | "place" | "country" | "latitude" | "longitude"
>;

/** Sites dived before whose name has a word starting with what was typed, the latest first. */
export function knownSites(dives: Dive[], typed: string): SiteFields[] {
  const query = plain(typed.trim());
  if (query.length < 2) return [];
  const found = oldestFirst(dives)
    .toReversed()
    .filter(({ siteName }) => siteName && ` ${plain(siteName)}`.includes(` ${query}`));
  const sites = new Map<string, SiteFields>();
  for (const site of bySite(found)) {
    // One that is on the map says more.
    const dive = site.find(positionOf) ?? site[0];
    const { siteName, place, country, latitude, longitude } = dive ?? {};
    const names = {
      ...(siteName !== undefined && { siteName }),
      ...(place !== undefined && { place }),
      ...(country !== undefined && { country }),
    };
    const key = [siteName, place, country].map((name) => plain(name ?? "")).join("/");
    // Without a place, or if they may be in two countries, dives with one name can be at different sites.
    const isOne = !sites.has(key) && (place !== undefined || site.length === 1);
    const position = isOne && latitude !== undefined && longitude !== undefined;
    sites.set(key, { ...names, ...(position && { latitude, longitude }) });
  }
  return [...sites.values()].slice(0, 4);
}

/** With the country only where two would read the same. */
export function labelOf({ siteName, place, country }: SiteFields, sites: SiteFields[]): string {
  const read = (site: SiteFields) => plain(`${site.siteName}/${site.place}`);
  const isTwin = sites.filter((other) => read(other) === read({ siteName, place })).length > 1;
  return [siteName, place, (isTwin || !place) && country].filter(Boolean).join(", ");
}
