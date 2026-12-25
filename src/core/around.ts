import type { Dive, DiveFields } from "./dive";
import { fieldsOf } from "./draft";
import { plain } from "./logbook";
import { distanceKm, positionOf, SAME_PLACE_KM } from "./places";
import { importedFields, same, type Typed } from "./source";

// What was entered for one dive is often true of the dives around it. This finds which, and what they lack.

/** How many days before or after still count as the same trip. */
const DAYS = 3;

type Values = Record<string, unknown>;

const pick =
  (...keys: (keyof DiveFields)[]) =>
  (fields: DiveFields): Values =>
    Object.fromEntries(keys.map((key) => [key, fields[key]]));

/** What belongs together, so that a course never lands on a fun dive, nor an island in another country. */
const TRAITS = {
  purpose: pick("purpose", "course"),
  location: pick("place", "country"),
  waterType: pick("waterType"),
  entryType: pick("entryType"),
  // Which tank of several is meant can't be told.
  tank: ({ tanks: [tank, ...more] = [] }: DiveFields): Values | undefined =>
    more.length > 0 ? undefined : { volumeLiters: tank?.volumeLiters, material: tank?.material },
  weightKilograms: pick("weightKilograms"),
  suit: pick("suit"),
  buddies: pick("buddies"),
  guide: pick("guide"),
  diveCenter: pick("diveCenter"),
};

export type Trait = keyof typeof TRAITS;
export const ALL_TRAITS = Object.keys(TRAITS) as Trait[];

/** The rest changes more often than not within a few days. */
const HOLDS_FOR_DAYS: Trait[] = ["purpose", "waterType", "buddies", "diveCenter"];

/** Only what the trait is about, for showing it. */
export function onlyTrait(fields: DiveFields, trait: Trait): DiveFields {
  return write({}, trait, recorded(TRAITS[trait](fields)));
}

const recorded = (values: Values = {}): Values =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));

const write = (fields: DiveFields, trait: Trait, values: Values): DiveFields =>
  trait === "tank"
    ? { ...fields, tanks: [{ ...fields.tanks?.[0], ...values }] }
    : { ...fields, ...values };

/** What a dive has now in the way of what was entered. */
export const changedTraits = (before: DiveFields, now: DiveFields): Trait[] =>
  ALL_TRAITS.filter((trait) => {
    const values = recorded(TRAITS[trait](now));
    return Object.keys(values).length > 0 && !same(values, recorded(TRAITS[trait](before)));
  });

/** A dive nearby that lacks something. */
export interface Neighbour {
  dive: Dive;
  /** What it would get. */
  traits: Trait[];
  /** Whether it is marked as fun, but only by an import. */
  isFun: boolean;
  isSameDay: boolean;
}

/** The dives of the same trip that lack some of these, in the order they were made. */
export function neighboursOf(from: Dive, dives: Dive[], traits: Trait[]): Neighbour[] {
  return dives
    .flatMap((dive): Neighbour[] => {
      const days = daysBetween(from.date, dive.date);
      if (dive.id === from.id || days === undefined || days > DAYS || !isNear(from, dive))
        return [];
      const missing = traits.filter((trait) => missingFrom(dive, from, trait));
      if (missing.length === 0) return [];
      const isFun = missing.includes("purpose") && dive.purpose === "fun";
      return [{ dive, traits: missing, isFun, isSameDay: days === 0 }];
    })
    .sort((a, b) => startOf(a.dive).localeCompare(startOf(b.dive)));
}

/** Whether these usually go for that dive too. */
export const isLikely = ({ isFun, isSameDay }: Neighbour, traits: Trait[]): boolean =>
  !(isFun && traits.includes("purpose")) &&
  (isSameDay || traits.every((trait) => HOLDS_FOR_DAYS.includes(trait)));

const startOf = ({ date = "", entryTime = "" }: Dive) => `${date} ${entryTime}`;

/** A dive with these filled in from another. Nothing else about it changes. */
export const filledIn = (dive: Dive, from: DiveFields, traits: Trait[]): DiveFields =>
  traits.reduce(
    (all, trait) => write(all, trait, missingFrom(dive, from, trait) ?? {}),
    fieldsOf(dive),
  );

/** What a dive could take over from another. Never what it has already, nor what was emptied on purpose. */
function missingFrom(dive: Dive, from: DiveFields, trait: Trait): Values | undefined {
  const wanted = recorded(TRAITS[trait](from));
  const all = TRAITS[trait](dive);
  if (!all) return undefined;
  const { cleared = [], removedFromTanks } = dive.stored.fields;
  const wasEmptied =
    trait === "tank"
      ? cleared.includes("tanks") || removedFromTanks !== undefined
      : cleared.some((key) => key in wanted);
  if (wasEmptied) return undefined;
  // SSI calls a dive fun unless told otherwise, so that isn't the diver's word on it.
  if (trait === "purpose" && from.purpose === "training" && isFunByImport(dive)) return wanted;
  const has = recorded(all);
  const agrees = Object.keys(has).every((key) => same(has[key], wanted[key]));
  const lacks = Object.keys(wanted).some((key) => has[key] === undefined);
  return agrees && lacks ? wanted : undefined;
}

function isFunByImport({ purpose, stored }: Dive): boolean {
  const isTyped = (fields: Typed): boolean =>
    fields.purpose !== undefined || (fields.combined ?? []).some((part) => isTyped(part.fields));
  return (
    purpose === "fun" && importedFields(stored.sources).purpose === "fun" && !isTyped(stored.fields)
  );
}

/** Undefined unless both are known to the day. */
function daysBetween(one = "", other = ""): number | undefined {
  if (one.length < 10 || other.length < 10) return undefined;
  return Math.abs(Date.parse(one) - Date.parse(other)) / 86_400_000;
}

/** By position, or for want of one by name. A dive that doesn't say where it was isn't taken to be near. */
function isNear(one: Dive, other: Dive): boolean {
  const [here, there] = [positionOf(one), positionOf(other)];
  if (here && there) return distanceKm(here, there) < SAME_PLACE_KM;
  const agree = (key: "place" | "siteName" | "country") => {
    const [a, b] = [one[key], other[key]];
    return a === undefined || b === undefined ? undefined : plain(a) === plain(b);
  };
  if (agree("country") === false) return false;
  return agree("place") ?? agree("siteName") ?? false;
}
