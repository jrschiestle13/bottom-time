import { z } from "zod";
import type { Dive } from "./dive";
import { placeOf, plain } from "./logbook";
import { dayOf } from "./match";
import {
  distanceKm,
  groupByPlace,
  isRecordedAs,
  type Part,
  type Place,
  type Position,
  positionOf,
  SAME_PLACE_KM,
} from "./places";
import { idSchema } from "./source";

// Names of the diver's own for places. They say which recorded places belong together, so that the dives stay as they are.

/** Room for everything the places take in one row. */
export const MOST_CHARACTERS = 250_000;

/** Recorded places by their name, and dives without one by their id. */
const membersSchema = z.strictObject({
  places: z.array(
    z.strictObject({ name: z.string().min(1), country: z.string().min(1).optional() }),
  ),
  dives: z.array(idSchema),
});
export type Members = z.infer<typeof membersSchema>;

const placeGroupSchema = membersSchema.extend({
  id: idSchema,
  name: z.string().trim().min(1).max(100),
  /** What the diver said doesn't belong to it, so that it isn't suggested again. */
  apart: membersSchema,
});
export type PlaceGroup = z.infer<typeof placeGroupSchema>;

export const placeGroupsSchema = z
  .array(placeGroupSchema)
  .refine((groups) => JSON.stringify(groups).length <= MOST_CHARACTERS, "That is too much to save.")
  .refine(
    (groups) => new Set(groups.map(({ id }) => id)).size === groups.length,
    "Two places have the same id.",
  );

const NOBODY: Members = { places: [], dives: [] };

/** What names this part of a place in a group. */
const membersOf = ({ recorded, dives }: Part): Members =>
  recorded ? { places: [recorded], dives: [] } : { places: [], dives: dives.map(({ id }) => id) };

const sameRecorded = (one: Members["places"][number], other: Members["places"][number]) =>
  plain(one.name) === plain(other.name) && plain(one.country ?? "") === plain(other.country ?? "");

const together = (all: Members[]): Members => ({
  places: all
    .flatMap(({ places }) => places)
    .filter((one, index, list) => list.findIndex((other) => sameRecorded(one, other)) === index),
  dives: [...new Set(all.flatMap(({ dives }) => dives))],
});

/** Also takes out what says the same without a country, or the part would stay. */
const without = ({ places, dives }: Members, parts: Part[]): Members => ({
  places: places.filter((place) => !parts.some((part) => isRecordedAs(part, place))),
  dives: dives.filter((id) => !parts.some((part) => part.dives.some((dive) => dive.id === id))),
});

/** Names a place, made of these parts of places as they are shown now. The rest of what is there becomes its own again. */
export function savePlace(
  groups: PlaceGroup[],
  { id, name, parts }: { id: string; name: string; parts: Part[] },
  dives: Dive[],
): PlaceGroup[] {
  const old = groups.find((group) => group.id === id);
  // What it has of dives that aren't in the log, since they may come back with a backup.
  const shown = groupByPlace(dives, groups).find((place) => place.group === id)?.parts ?? [];
  const absent = old ? without(old, shown) : NOBODY;
  const now: PlaceGroup = {
    id,
    name: name.trim(),
    ...together([absent, ...parts.map(membersOf)]),
    apart: old ? without(old.apart, parts) : NOBODY,
  };
  const others = groups.filter((group) => group !== old).map((group) => leave(group, parts));
  const all = [...others.filter(hasMembers), now];
  // What could have been chosen and wasn't is a no. Dives that don't say where they were couldn't.
  return suggestionsOf(dives, all).reduce(
    (list, one) => (one.group.id === id && isSomewhere(one.part) ? keepApart(list, one) : list),
    all,
  );
}

const isSomewhere = ({ recorded, dives }: Part) =>
  recorded !== undefined || dives.some((dive) => positionOf(dive));
const hasMembers = ({ places, dives }: Members) => places.length + dives.length > 0;
const leave = (group: PlaceGroup, parts: Part[]): PlaceGroup => ({
  ...group,
  ...without(group, parts),
});

/** Shows the places as they are recorded again. */
export const forgetPlace = (groups: PlaceGroup[], id: string): PlaceGroup[] =>
  groups.filter((group) => group.id !== id);

/** Dives that may belong to a place with a name of the diver's own. */
export interface PlaceSuggestion {
  group: PlaceGroup;
  part: Part;
  why: "near" | "name" | "days";
  /** How far apart they are if they are near. Otherwise only for putting them in order. */
  km: number;
}

/** How many days before or after still count as the same trip. */
const DAYS = 3;
/** Further than anyone goes for a day trip. */
const SAME_TRIP_KM = 300;

/** For every dive that isn't in one, the nearest of these places, unless the diver said no to that. */
export function suggestionsOf(dives: Dive[], groups: PlaceGroup[]): PlaceSuggestion[] {
  if (groups.length === 0) return [];
  const places = groupByPlace(dives, groups);
  const named = places.flatMap((place) => {
    const group = groups.find(({ id }) => id === place.group);
    return group ? [{ group, spots: spotsOf(place.dives) }] : [];
  });
  return places
    .filter(({ group }) => !group)
    .flatMap(({ parts, position }) =>
      // Dives that say nothing of where they were have nothing in common.
      parts.flatMap((part) =>
        part.recorded || position ? [part] : part.dives.map((dive) => ({ ...part, dives: [dive] })),
      ),
    )
    .flatMap((part) => {
      const own = spotsOf(part.dives);
      const [best] = named
        .filter(({ group }) => !isApart(group, part))
        .flatMap(({ group, spots }): PlaceSuggestion[] => {
          const { km, days } = closeness(own, spots);
          if (km !== undefined && km < SAME_PLACE_KM) return [{ group, part, why: "near", km }];
          const isCalled = plain(part.name ?? "") === plain(group.name);
          if (isCalled && (km ?? 0) < SAME_TRIP_KM) {
            return [{ group, part, why: "name", km: SAME_PLACE_KM }];
          }
          return days <= DAYS ? [{ group, part, why: "days", km: SAME_TRIP_KM }] : [];
        })
        .sort((a, b) => a.km - b.km);
      return best ? [best] : [];
    });
}

interface Spot {
  position: Position | undefined;
  day: number | undefined;
}
/** Each spot and day once, because a trip has many dives. */
const spotsOf = (dives: Dive[]): Spot[] => [
  ...new Map(
    dives.map((dive) => {
      const spot = { position: positionOf(dive), day: dayOf(dive) };
      return [JSON.stringify(spot), spot];
    }),
  ).values(),
];

function closeness(some: Spot[], others: Spot[]) {
  let km: number | undefined;
  let days = Number.POSITIVE_INFINITY;
  for (const one of some) {
    for (const other of others) {
      const apart =
        one.position && other.position ? distanceKm(one.position, other.position) : undefined;
      if (apart !== undefined && (km === undefined || apart < km)) km = apart;
      if (one.day === undefined || other.day === undefined) continue;
      if (apart === undefined || apart < SAME_TRIP_KM) {
        days = Math.min(days, Math.abs(one.day - other.day));
      }
    }
  }
  return { km, days };
}

const isApart = ({ apart }: PlaceGroup, part: Part): boolean =>
  apart.places.some((place) => isRecordedAs(part, place)) ||
  (!part.recorded && part.dives.some(({ id }) => apart.dives.includes(id)));

const change = (groups: PlaceGroup[], id: string, to: (group: PlaceGroup) => PlaceGroup) =>
  groups.map((group) => (group.id === id ? to(group) : group));

export const accept = (groups: PlaceGroup[], { group, part }: PlaceSuggestion): PlaceGroup[] =>
  change(groups, group.id, (now) => ({ ...now, ...together([now, membersOf(part)]) }));

export const keepApart = (groups: PlaceGroup[], { group, part }: PlaceSuggestion): PlaceGroup[] =>
  change(groups, group.id, (now) => ({ ...now, apart: together([now.apart, membersOf(part)]) }));

/** What to call the place of a dive: the diver's own name for it, or else as recorded. */
export function placeNamer(
  dives: Dive[],
  groups: PlaceGroup[],
): (dive: Dive) => string | undefined {
  const names = new Map(
    groups.length === 0
      ? []
      : groupByPlace(dives, groups).flatMap(({ group, name, dives }) =>
          group ? dives.map(({ id }) => [id, name] as const) : [],
        ),
  );
  return (dive) => names.get(dive.id) ?? placeOf(dive);
}

/** Every other place: first those near it or in its country, then by how far they are. */
export function othersByDistance(places: Place[], from: Place): { place: Place; km?: number }[] {
  const countriesOf = ({ dives }: Place) =>
    dives.flatMap(({ country }) => country ?? []).map(plain);
  const own = new Set(countriesOf(from));
  return places
    .filter((place) => place !== from && (place.name !== undefined || place.position))
    .map((place) => {
      const apart =
        from.position && place.position ? distanceKm(from.position, place.position) : undefined;
      const isLikely =
        (apart ?? SAME_PLACE_KM) < SAME_PLACE_KM ||
        countriesOf(place).some((country) => own.has(country));
      const order = [isLikely ? 0 : 1, apart ?? Number.MAX_VALUE] as const;
      return { place, order, ...(apart !== undefined && { km: apart }) };
    })
    .sort(({ order: a }, { order: b }) => a[0] - b[0] || a[1] - b[1])
    .map(({ order: _, ...one }) => one);
}

/** Adds the groups of a backup. What is here stays, and what it already names isn't named twice. */
export function restoreGroups(here: PlaceGroup[], backup: PlaceGroup[]): PlaceGroup[] {
  const result = [...here];
  for (const group of backup) {
    if (result.some(({ id }) => id === group.id)) continue;
    const left: Members = {
      places: group.places.filter(
        (place) => !result.some(({ places }) => places.some((other) => sameRecorded(place, other))),
      ),
      dives: group.dives.filter((id) => !result.some(({ dives }) => dives.includes(id))),
    };
    if (hasMembers(left)) result.push({ ...group, ...left });
  }
  return result;
}
