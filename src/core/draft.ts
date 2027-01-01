import type { z } from "zod";
import { animalKey } from "./animals";
import { type Dive, type DiveFields, diveFieldsSchema } from "./dive";
import { plain } from "./logbook";
import type { SiteFields } from "./places";
import { isElsewhere, type KnownSite } from "./sites";
import { importedFields } from "./source";
import { formatNumber, isAmbiguous, type Measure, parseNumber, type UnitSystem } from "./units";

/**
 * A half-filled form. Numbers keep their exact metric value beside the text, so that opening and
 * saving a dive, or switching units, never rounds what was stored.
 */
export interface Draft {
  numbers: Record<NumberKey, { text: string; value: number | undefined }>;
  texts: Record<TextKey, string>;
}

export const NUMBERS = {
  diveNumber: "count",
  latitude: "degrees",
  longitude: "degrees",
  durationSeconds: "duration",
  maxDepthMeters: "depth",
  avgDepthMeters: "depth",
  minWaterTempCelsius: "temperature",
  maxWaterTempCelsius: "temperature",
  airTempCelsius: "temperature",
  visibilityMeters: "distance",
  weightKilograms: "weight",
  // The first tank.
  volumeLiters: "volume",
  oxygenPercent: "percent",
  startBar: "pressure",
  endBar: "pressure",
} as const satisfies Record<string, Measure>;

export type NumberKey = keyof typeof NUMBERS;

const TANK_NUMBERS = ["volumeLiters", "oxygenPercent", "startBar", "endBar"] as const;

/** Kept as typed. */
const PLAIN_TEXTS = [
  "entryTime",
  "purpose",
  "course",
  "siteName",
  "place",
  "country",
  "current",
  "waterType",
  "entryType",
  "suit",
  "guide",
  "diveCenter",
  "albumLink",
  "notes",
] as const;

export type TextKey =
  | (typeof PLAIN_TEXTS)[number]
  | "year"
  | "month"
  | "day"
  | "material"
  | "rating"
  | "buddies"
  | "wildlife";

export type FieldKey = NumberKey | TextKey;

export type Errors = Partial<Record<FieldKey, string>>;

const NUMBER_KEYS = Object.keys(NUMBERS) as NumberKey[];
const isTankNumber = (key: NumberKey): key is (typeof TANK_NUMBERS)[number] =>
  (TANK_NUMBERS as readonly string[]).includes(key);

export function toDraft(dive: DiveFields, units: UnitSystem): Draft {
  const [tank] = dive.tanks ?? [];
  const [year = "", month = "", day = ""] = dive.date?.split("-") ?? [];
  const numbers = Object.fromEntries(
    NUMBER_KEYS.map((key) => {
      const value = isTankNumber(key) ? tank?.[key] : dive[key as keyof DiveFields];
      return [key, asNumber(value as number | undefined, key, units)];
    }),
  ) as Draft["numbers"];
  const texts = Object.fromEntries(PLAIN_TEXTS.map((key) => [key, dive[key] ?? ""]));
  return {
    numbers,
    texts: {
      ...(texts as Record<(typeof PLAIN_TEXTS)[number], string>),
      year,
      month,
      day: day.replace(/^0/, ""),
      material: tank?.material ?? "",
      rating: dive.rating?.toString() ?? "",
      buddies: dive.buddies?.join("\n") ?? "",
      wildlife: dive.wildlife?.map(({ name }) => name).join("\n") ?? "",
    },
  };
}

const asNumber = (value: number | undefined, key: NumberKey, units: UnitSystem) => ({
  text: value === undefined ? "" : formatNumber(value, NUMBERS[key], units),
  value,
});

export const setText = (draft: Draft, key: TextKey, text: string): Draft => ({
  ...draft,
  texts: { ...draft.texts, [key]: text },
});

export const setNumber = (
  draft: Draft,
  key: NumberKey,
  text: string,
  units: UnitSystem,
): Draft => ({
  ...draft,
  numbers: { ...draft.numbers, [key]: { text, value: parseNumber(text, NUMBERS[key], units) } },
});

/** Rewrites the numbers in other units. Anything that isn't a number yet stays as typed. */
export const switchUnits = (draft: Draft, units: UnitSystem): Draft => ({
  ...draft,
  numbers: Object.fromEntries(
    NUMBER_KEYS.map((key) => {
      const number = draft.numbers[key];
      return [key, Number.isNaN(number.value) ? number : asNumber(number.value, key, units)];
    }),
  ) as Draft["numbers"],
});

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** Reads the form back. `original` supplies what the form doesn't show, such as a second tank. */
export function fromDraft(
  draft: Draft,
  original: DiveFields = {},
): { fields: DiveFields } | { errors: Errors } {
  const { texts, numbers } = draft;
  const errors: Errors = {};
  const fields: Record<string, unknown> = { ...original };
  const [firstTank, ...otherTanks] = original.tanks ?? [];
  const tank: Record<string, unknown> = { ...firstTank };
  // Leaves out anything empty, so that a cleared field is gone instead of blank.
  const put = (target: Record<string, unknown>, key: string, value: unknown) => {
    if (value === undefined || value === "") delete target[key];
    else target[key] = value;
  };

  for (const key of NUMBER_KEYS) {
    const { text, value } = numbers[key];
    if (Number.isNaN(value)) {
      errors[key] = isAmbiguous(text)
        ? "Leave out the comma, or use a point for decimals."
        : "Use a number, or leave it empty.";
    } else put(isTankNumber(key) ? tank : fields, key, value);
  }
  for (const key of PLAIN_TEXTS) put(fields, key, texts[key].trim());
  put(fields, "albumLink", withHttps(texts.albumLink.trim()));
  // Only training has one, and only then the form shows it.
  if (texts.purpose !== "training") put(fields, "course", undefined);
  put(tank, "material", texts.material);
  put(fields, "rating", texts.rating ? Number(texts.rating) : undefined);

  const buddies = lines(texts.buddies);
  put(fields, "buddies", buddies.length ? buddies : undefined);
  const wildlife = lines(texts.wildlife).map(
    // Its species isn't in the form, so that stays, also when only the spelling is corrected.
    (name) => ({
      ...original.wildlife?.find((animal) => animalKey(animal.name) === animalKey(name)),
      name,
    }),
  );
  put(fields, "wildlife", wildlife.length ? wildlife : undefined);

  const hasTank = Object.keys(tank).length > 0;
  // An emptied first tank keeps its place if there are others after it.
  const tanks = hasTank || otherTanks.length ? [tank, ...otherTanks] : undefined;
  put(fields, "tanks", tanks);

  const { date, errors: inDate } = readDate(texts);
  Object.assign(errors, inDate);
  put(fields, "date", date);

  // Checked even if something above is wrong, so that every mistake is shown at once.
  const result = diveFieldsSchema.safeParse(fields);
  for (const issue of result.error?.issues ?? []) {
    const [first, , inTank] = issue.path;
    const key = (first === "tanks" ? inTank : first) as FieldKey | "date";
    if (key === "date") errors.day = NO_SUCH_DAY;
    else errors[key] = key === "albumLink" ? WHOLE_LINK : explain(issue);
  }
  return result.success && Object.keys(errors).length === 0 ? { fields: result.data } : { errors };
}

/** An address as people type it, such as example.com/a. A word without a point is no address. */
export const withHttps = (address: string) =>
  /^[^\s/:?#]+\.[^\s/:?#]/.test(address) ? `https://${address}` : address;

export const WHOLE_ADDRESS = "Use a whole address, such as https://www.example.com.";

const WHOLE_LINK = "Use the whole link to the album, starting with https://.";

export const NO_SUCH_DAY = "There is no such day in that month.";

export interface DateTexts {
  year: string;
  month: string;
  day: string;
}

/** A date as precise as it was typed, or what is wrong with it. Whether that month has the day is for the schema. */
export function readDate(texts: DateTexts): {
  date?: string | undefined;
  errors: Partial<DateTexts>;
} {
  const errors: Partial<DateTexts> = {};
  const year = texts.year.trim();
  const day = texts.day.trim();
  if (year && !/^\d{4}$/.test(year)) errors.year = "Use four digits, such as 2014.";
  else if (!year && (texts.month || day)) errors.year = "Add the year too.";
  if (day && !texts.month) errors.month = "Add the month too.";
  if (day && !/^([1-9]|[12]\d|3[01])$/.test(day.replace(/^0/, ""))) errors.day = NO_SUCH_DAY;
  if (Object.keys(errors).length > 0) return { errors };
  const parts = [year, texts.month, day ? day.padStart(2, "0") : ""];
  return { date: parts.filter(Boolean).join("-") || undefined, errors };
}

function explain(issue: z.core.$ZodIssue): string {
  if (issue.code === "invalid_type") return "Use a whole number.";
  if (issue.code === "too_small" && issue.minimum === 0) {
    return issue.inclusive ? "This can't be below zero." : "This has to be above zero.";
  }
  return "This looks out of range. Check the number and its unit.";
}

/**
 * What usually stays the same from one dive of a trip to the next. Not the time offset: the form doesn't
 * show it, so a wrong one would go unnoticed when the place or date is changed. `HOLDS_FOR_DAYS` in around.ts is
 * stricter, because it is about dives that aren't in view.
 */
export function sameTrip(last: DiveFields): DiveFields {
  const { date, place, country, waterType, weightKilograms, suit } = last;
  const { buddies, guide, diveCenter, albumLink } = last;
  const kept = {
    date,
    place,
    country,
    waterType,
    weightKilograms,
    suit,
    buddies,
    guide,
    diveCenter,
    albumLink,
  };
  return Object.fromEntries(
    Object.entries(kept).filter(([, value]) => value !== undefined),
  ) as DiveFields;
}

/** Fills in whatever is still empty from another dive. What has been typed stays. */
export function fillIn(draft: Draft, from: DiveFields, units: UnitSystem): Draft {
  const other = toDraft(from, units);
  const dated = draft.texts.year || draft.texts.month || draft.texts.day;
  const keep = (key: string, text: string) =>
    text !== "" || (dated && ["year", "month", "day"].includes(key));
  const fill = <T>(
    mine: Record<string, T>,
    theirs: Record<string, T>,
    text: (value: T) => string,
  ) =>
    Object.fromEntries(
      Object.entries(mine).map(([key, value]) => [
        key,
        keep(key, text(value)) ? value : theirs[key],
      ]),
    );
  return {
    numbers: fill(draft.numbers, other.numbers, ({ text }) => text) as Draft["numbers"],
    texts: fill(draft.texts, other.texts, (text) => text) as Draft["texts"],
  };
}

/**
 * Whether the position in the form stays when `site` is picked for a saved dive: it was measured or typed
 * just now, or the dive doesn't move to another site. Only the position of the site it leaves goes.
 */
export function keepsPosition({ numbers }: Draft, site: SiteFields, dive?: Dive): boolean {
  const keys = ["latitude", "longitude"] as const;
  if (keys.every((key) => numbers[key].text === "")) return false;
  if (!dive || keys.some((key) => numbers[key].value !== dive[key])) return true;
  // Also if it was corrected by hand: that was about this dive, not about its site.
  if (importedFields(dive.stored.sources).latitude !== undefined) return true;
  // A name or place that was left out says nothing against it.
  const agrees = (key: "siteName" | "place" | "country") =>
    !dive[key] || !site[key] || plain(dive[key]) === plain(site[key]);
  return agrees("siteName") && agrees("place") && agrees("country");
}

/**
 * Fills in a site that was dived before. Its place and country go together, so they replace what was
 * there, and so does its position, unless `keepsPosition` says so.
 */
export function pickSite(
  draft: Draft,
  site: SiteFields,
  units: UnitSystem,
  keepsPosition: boolean,
): Draft {
  const { texts, numbers } = toDraft(site, units);
  const { siteName, place, country } = texts;
  const { latitude, longitude } = numbers;
  return {
    texts: { ...draft.texts, siteName, ...((place || country) && { place, country }) },
    numbers: { ...draft.numbers, ...(!keepsPosition && { latitude, longitude }) },
  };
}

/**
 * A site from the database, whose places are districts on a map, with the place that is already in the
 * form: "Red Sea" stays, unless the country says that it is another or the place is known to be elsewhere.
 */
export function withOwnPlace(site: SiteFields, { texts }: Draft, sites: KnownSite[]): SiteFields {
  const { place, country } = texts;
  if (!place || (country && site.country && plain(country) !== plain(site.country))) return site;
  if (!country && isElsewhere(place, site, sites)) return site;
  return { ...site, place, ...(country && { country }) };
}

/** A form before and after a site was picked. */
export interface Pick {
  before: Draft;
  after: Draft;
}

/** Puts back what a pick replaced, except what was changed again since. */
export function undoPick(draft: Draft, { before, after }: Pick): Draft {
  const isAsPicked = (key: "place" | "country" | "latitude" | "longitude") =>
    key === "place" || key === "country"
      ? draft.texts[key] === after.texts[key]
      : draft.numbers[key].text === after.numbers[key].text;
  const { place, country } = before.texts;
  const { latitude, longitude } = before.numbers;
  return {
    texts: {
      ...draft.texts,
      ...(isAsPicked("place") && isAsPicked("country") && { place, country }),
    },
    numbers: {
      ...draft.numbers,
      ...(isAsPicked("latitude") && isAsPicked("longitude") && { latitude, longitude }),
    },
  };
}

/** A saved dive without what the database adds. */
export function fieldsOf({
  id: _id,
  version: _version,
  stored: _stored,
  ...fields
}: Dive): DiveFields {
  return fields;
}
