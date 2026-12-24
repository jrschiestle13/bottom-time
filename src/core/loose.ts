import type { z } from "zod";
import { type DiveFields, diveFieldsSchema, tankSchema } from "./dive";

// For reading files that other programs wrote, where anything can be missing or odd.

export type Loose = Record<string, unknown>;

export const object = (value: unknown): Loose | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Loose) : undefined;
export const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
export const number = (value: unknown) => (isNumber(value) ? value : undefined);

/** Leaves out what can't be right, so that one odd reading doesn't lose the dive. */
export const plausible = (fields: { [Key in keyof DiveFields]: unknown }): DiveFields =>
  keepValid(diveFieldsSchema.shape, fields);

/** The same for the first tank, or undefined if nothing is left of it. */
export function plausibleTank(tank: Loose): DiveFields["tanks"] {
  const kept = keepValid(tankSchema.shape, tank);
  return Object.keys(kept).length > 0 ? [kept] : undefined;
}

function keepValid(shape: Record<string, z.ZodType>, values: Loose) {
  return Object.fromEntries(
    Object.entries(values).flatMap(([key, value]) => {
      const result = shape[key]?.safeParse(value);
      return result?.success && result.data !== undefined ? [[key, result.data]] : [];
    }),
  );
}
