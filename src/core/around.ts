import type { Dive, DiveFields } from "./dive";
import { fieldsOf } from "./draft";
import { oldestFirst, plain } from "./logbook";
import { dayOf } from "./match";
import { distanceKm, positionOf, SAME_PLACE_KM } from "./places";
import { importedFields, PURPOSE, same, type Typed } from "./source";

// What was entered for one dive is often true of the dives around it. This finds which, and what they lack.

/** How many days before or after still count as the same trip. */
const DAYS = 3;

type Values = Record<string, unknown>;

const pick =
  (...keys: (keyof DiveFields)[]) =>
  (fields: DiveFields): Values =>
    Object.fromEntries(keys.map((key) => [key, fields[key]]));

/** What belongs together is one, so that a course never lands on a fun dive. */
const TRAITS = {
  purpose: pick(...PURPOSE),
  place: pick("place"),
  country: pick("country"),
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

/**
 * Safe to tick for a whole trip. The rest often changes from one day to the next. `sameTrip` in draft.ts takes more,
 * because the diver has it all in view there.
 */
const HOLDS_FOR_DAYS: Trait[] = ["purpose", "country", "waterType", "buddies", "diveCenter"];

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

/** Something that dives nearby lack. */
export interface Offer {
  trait: Trait;
  /** Oldest first. */
  dives: {
    dive: Dive;
    /** Whether it is marked as fun, but only by an import. */
    isFun: boolean;
    /** Whether it usually goes for that dive too. */
    isLikely: boolean;
  }[];
}

/** Which of these the other dives of the trip lack. */
export function offersOf(from: Dive, dives: Dive[], traits: Trait[]): Offer[] {
  const trip = oldestFirst(dives).flatMap((dive) => {
    const days = daysBetween(from, dive);
    const isIn = dive.id !== from.id && days !== undefined && days <= DAYS && isNear(from, dive);
    return isIn ? [{ dive, isSameDay: days === 0 }] : [];
  });
  return traits.flatMap((trait) => {
    const lacking = trip.flatMap(({ dive, isSameDay }) => {
      if (!missingFrom(dive, from, trait)) return [];
      const isFun = trait === "purpose" && dive.purpose === "fun";
      const isOtherPlace = trait === "country" && agree(dive, from, "place") === false;
      const isLikely = !isFun && !isOtherPlace && (isSameDay || HOLDS_FOR_DAYS.includes(trait));
      return [{ dive, isFun, isLikely }];
    });
    return lacking.length > 0 ? [{ trait, dives: lacking }] : [];
  });
}

/** A dive with these filled in from another. Nothing else about it changes. */
export const filledIn = (dive: Dive, from: Dive, traits: Trait[]): DiveFields =>
  traits.reduce((all, trait) => {
    const values = missingFrom(dive, from, trait);
    return values ? write(all, trait, values) : all;
  }, fieldsOf(dive));

/**
 * What a dive could take over from another. Never what it has already, nor what an import had
 * and the diver emptied. Emptying what was typed leaves no trace.
 */
function missingFrom(dive: Dive, from: Dive, trait: Trait): Values | undefined {
  // SSI calls a dive fun unless told otherwise, so that isn't the diver's word on either of them.
  if (trait === "purpose" && isFunByImport(from)) return undefined;
  const wanted = recorded(TRAITS[trait](from));
  const all = TRAITS[trait](dive);
  if (!all) return undefined;
  const { cleared = [], removedFromTanks } = dive.stored.fields;
  const wasEmptied =
    trait === "tank"
      ? cleared.includes("tanks") || removedFromTanks !== undefined
      : cleared.some((key) => key in wanted);
  if (wasEmptied) return undefined;
  if (trait === "purpose" && from.purpose === "training" && isFunByImport(dive)) return wanted;
  // An island near a border.
  if (trait === "place" && agree(dive, from, "country") === false) return undefined;
  const has = recorded(all);
  // A tank's size and material can be filled in separately, but a course must never end up on a fun dive.
  const agrees = Object.keys(has).every(
    (key) => same(has[key], wanted[key]) || (trait === "tank" && wanted[key] === undefined),
  );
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
function daysBetween(one: Dive, other: Dive): number | undefined {
  const [a, b] = [dayOf(one), dayOf(other)];
  return a === undefined || b === undefined ? undefined : Math.abs(a - b);
}

/** Undefined unless both say. */
function agree(one: Dive, other: Dive, key: "place" | "siteName" | "country") {
  const [a, b] = [one[key], other[key]];
  return a === undefined || b === undefined ? undefined : plain(a) === plain(b);
}

/** By position, or for want of one by name. A dive that doesn't say where it was isn't taken to be near. */
function isNear(one: Dive, other: Dive): boolean {
  const [here, there] = [positionOf(one), positionOf(other)];
  if (here && there) return distanceKm(here, there) < SAME_PLACE_KM;
  if (agree(one, other, "country") === false) return false;
  return agree(one, other, "place") ?? agree(one, other, "siteName") ?? false;
}
