import { z } from "zod";

/** Wide enough for hot springs and ice. Catches unconverted kelvin, and Fahrenheit from warm water. */
const temperature = z.number().min(-5).max(60);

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

  siteName: z.string().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),

  durationSeconds: z.number().nonnegative().optional(),
  maxDepthMeters: z.number().nonnegative().optional(),
  avgDepthMeters: z.number().nonnegative().optional(),
  minWaterTempCelsius: temperature.optional(),
  maxWaterTempCelsius: temperature.optional(),

  rating: z.number().int().min(1).max(5).optional(),
  notes: z.string().optional(),
});

export type DiveFields = z.infer<typeof diveFieldsSchema>;

/** Goes up by one each time a dive is saved, so that an edit made from an old copy is noticed. */
export const versionSchema = z.number().int().positive();

/** A dive as saved. */
export type Dive = DiveFields & { id: string; version: number };
