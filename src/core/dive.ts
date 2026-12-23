import { z } from "zod";

/**
 * First sketch of a logged dive. See docs/data-model.md for the full plan.
 *
 * Every descriptive field is optional: a dive remembered only as "Belize, 2014"
 * is as valid as one with a full computer profile. Units are always metric;
 * convert for display only.
 */
export const diveSchema = z.object({
  id: z.string().min(1),

  /** Local date at the dive site, as precise as is known: YYYY, YYYY-MM or YYYY-MM-DD. */
  date: z.union([z.string().regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/), z.iso.date()]).optional(),
  /** Local wall-clock entry time at the dive site, HH:MM. */
  entryTime: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  /** Offset from UTC at the dive site, when known. */
  utcOffsetMinutes: z.number().int().optional(),

  siteName: z.string().optional(),
  latitude: z.number().min(-90).max(90).optional(),
  longitude: z.number().min(-180).max(180).optional(),

  durationSeconds: z.number().nonnegative().optional(),
  maxDepthMeters: z.number().nonnegative().optional(),
  avgDepthMeters: z.number().nonnegative().optional(),
  minWaterTempCelsius: z.number().optional(),
  maxWaterTempCelsius: z.number().optional(),

  rating: z.number().int().min(1).max(5).optional(),
  notes: z.string().optional(),
});

export type Dive = z.infer<typeof diveSchema>;
