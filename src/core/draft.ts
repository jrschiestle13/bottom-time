import { type Dive, type DiveFields, diveFieldsSchema } from "./dive";
import { formatNumber, type Measure, parseNumber, type UnitSystem } from "./units";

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
  "siteName",
  "place",
  "country",
  "current",
  "waterType",
  "entryType",
  "suit",
  "guide",
  "diveCenter",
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
    const { value } = numbers[key];
    if (Number.isNaN(value)) errors[key] = "Use a number, or leave it empty.";
    else put(isTankNumber(key) ? tank : fields, key, value);
  }
  for (const key of PLAIN_TEXTS) put(fields, key, texts[key].trim());
  put(tank, "material", texts.material);
  put(fields, "rating", texts.rating ? Number(texts.rating) : undefined);

  const buddies = lines(texts.buddies);
  put(fields, "buddies", buddies.length ? buddies : undefined);
  const wildlife = lines(texts.wildlife).map(
    (name) => original.wildlife?.find((seen) => seen.name === name) ?? { name },
  );
  put(fields, "wildlife", wildlife.length ? wildlife : undefined);

  const hasTank = Object.keys(tank).length > 0;
  // An emptied first tank keeps its place if there are others after it.
  const tanks = hasTank || otherTanks.length ? [tank, ...otherTanks] : undefined;
  put(fields, "tanks", tanks);

  const year = texts.year.trim();
  const day = texts.day.trim();
  if (year && !/^\d{4}$/.test(year)) errors.year = "Use four digits, such as 2014.";
  else if (!year && (texts.month || day)) errors.year = "Add the year too.";
  if (day && !texts.month) errors.month = "Add the month too.";
  put(
    fields,
    "date",
    [year, texts.month, day.padStart(day ? 2 : 0, "0")].filter(Boolean).join("-"),
  );

  if (Object.keys(errors).length === 0) {
    const result = diveFieldsSchema.safeParse(fields);
    if (result.success) return { fields: result.data };
    for (const issue of result.error.issues) {
      const [first, , inTank] = issue.path;
      if (first === "date") errors.day = "There is no such day in that month.";
      else {
        const key = (first === "tanks" ? inTank : first) as FieldKey;
        errors[key] =
          issue.code === "too_small" && issue.minimum === 0
            ? "This can't be below zero."
            : "This looks out of range. Check the number and its unit.";
      }
    }
  }
  return { errors };
}

/** What usually stays the same from one dive of a trip to the next. */
export function sameTrip(last: DiveFields): DiveFields {
  const { date, utcOffsetMinutes, place, country, waterType, weightKilograms, suit } = last;
  const { buddies, guide, diveCenter } = last;
  const kept = {
    date,
    utcOffsetMinutes,
    place,
    country,
    waterType,
    weightKilograms,
    suit,
    buddies,
    guide,
    diveCenter,
  };
  return Object.fromEntries(
    Object.entries(kept).filter(([, value]) => value !== undefined),
  ) as DiveFields;
}

/** A saved dive without what the database adds. */
export function fieldsOf({ id: _id, version: _version, ...fields }: Dive): DiveFields {
  return fields;
}
