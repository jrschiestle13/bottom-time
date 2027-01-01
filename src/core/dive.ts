import { z } from "zod";
import type { StoredDive } from "./source";

/** Wide enough for hot springs and ice. Catches unconverted kelvin, and Fahrenheit from warm water. */
export const waterTemperature = z.number().min(-5).max(60);

const text = z.string().trim().min(1);
/** Only a web page, since a link could also run something. */
export const webPage = z.url({ protocol: /^https?$/ }).max(2000);
export const pressure = z.number().min(0).max(400);

export const tankSchema = z.strictObject({
  volumeLiters: z.number().positive().max(50).optional(),
  material: z.enum(["steel", "aluminium"]).optional(),
  /** 21 is air. */
  oxygenPercent: z.number().min(1).max(100).optional(),
  startBar: pressure.optional(),
  endBar: pressure.optional(),
});

/** Licences that allow showing a picture here, with credit. Not the ones that forbid changing it. */
export const LICENCES = ["CC0", "CC BY", "CC BY-SA", "CC BY-NC", "CC BY-NC-SA"] as const;

/** Only iNaturalist's public picture store, whatever a restored backup says. */
export const PHOTO_ADDRESS =
  /^https:\/\/inaturalist-open-data\.s3\.amazonaws\.com\/photos\/\d+\/\w+\.\w+$/;

/** Which species an animal is, as chosen from iNaturalist by the diver. */
const speciesSchema = z.strictObject({
  taxonId: z.number().int().positive(),
  latin: text,
  /** Someone else's picture of one, always shown with its credit. */
  photo: z
    .strictObject({
      url: z.string().regex(PHOTO_ADDRESS),
      by: text,
      licence: z.enum(LICENCES),
    })
    .optional(),
});

export type Species = z.infer<typeof speciesSchema>;

/**
 * What can be recorded about a dive. See docs/data-model.md for the full plan.
 *
 * Every field is optional: a dive remembered only as "Belize, 2014"
 * is as valid as one with a full computer profile. Units are always metric;
 * convert for display only.
 *
 * Unknown fields are refused, because dropping them silently would lose data.
 */
export const diveFieldsSchema = z.strictObject({
  /** Local date at the dive site, as precise as is known: YYYY, YYYY-MM or YYYY-MM-DD. */
  date: z.union([z.string().regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/), z.iso.date()]).optional(),
  /** Local wall-clock entry time at the dive site, HH:MM. */
  entryTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  /** Offset from UTC at the dive site, when known. No place has ever been 16 hours away. */
  utcOffsetMinutes: z.number().int().min(-960).max(960).optional(),

  /** The diver's own count. Data, not an id: it can be missing, repeated or changed. */
  diveNumber: z.number().int().positive().optional(),

  /** Made for a certification or just for fun. Without it nobody said, which isn't the same as fun. */
  purpose: z.enum(["training", "fun"]).optional(),
  /** What the training was for, such as Rescue Diver. */
  course: text.optional(),

  siteName: text.optional(),
  /** The island, town or area, such as Bonaire. */
  place: text.optional(),
  country: text.optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),

  durationSeconds: z.number().nonnegative().optional(),
  maxDepthMeters: z.number().nonnegative().optional(),
  avgDepthMeters: z.number().nonnegative().optional(),
  minWaterTempCelsius: waterTemperature.optional(),
  maxWaterTempCelsius: waterTemperature.optional(),
  airTempCelsius: z.number().min(-60).max(60).optional(),

  visibilityMeters: z.number().nonnegative().max(200).optional(),
  current: z.enum(["none", "light", "moderate", "strong"]).optional(),
  waterType: z.enum(["salt", "fresh", "brackish"]).optional(),
  entryType: z.enum(["shore", "boat"]).optional(),

  tanks: z.array(tankSchema).optional(),
  weightKilograms: z.number().nonnegative().max(100).optional(),
  suit: text.optional(),

  buddies: z.array(text).optional(),
  guide: text.optional(),
  diveCenter: text.optional(),
  /** The name is the diver's own words, and stays that way when a species is chosen. */
  wildlife: z.array(z.strictObject({ name: text, species: speciesSchema.optional() })).optional(),

  /**
   * Where its photos are, such as an album in Google Photos. Only ever opened. Some browsers take a name with a space
   * for an address, so that is refused here. `webPage` doesn't, because training saved before may have one.
   */
  albumLink: webPage.regex(/^\S+$/).optional(),

  rating: z.number().int().min(1).max(5).optional(),
  notes: text.optional(),
});

export type DiveFields = z.infer<typeof diveFieldsSchema>;

export type DiveKey = keyof DiveFields;
export const FIELD_KEYS = Object.keys(diveFieldsSchema.shape) as DiveKey[];

/** Goes up by one each time a dive is saved, so that an edit made from an old copy is noticed. */
export const versionSchema = z.number().int().positive().max(1_000_000_000);

/** A dive as it is shown, with what its imports say filled in. */
export type Dive = DiveFields & { id: string; version: number; stored: StoredDive };

/** "1 dive", "2 dives". */
export const countDives = (dives: number) => `${dives} ${dives === 1 ? "dive" : "dives"}`;
