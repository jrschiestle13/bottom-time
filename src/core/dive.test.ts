import { describe, expect, it } from "vitest";
import { diveFieldsSchema } from "./dive";

const accepts = (value: unknown) => diveFieldsSchema.safeParse(value).success;

describe("diveFieldsSchema", () => {
  it("accepts a dive with no details at all", () => {
    expect(accepts({})).toBe(true);
  });

  it.each(["2014", "2014-06", "2014-06-21"])("accepts the partial date %s", (date) => {
    expect(accepts({ date })).toBe(true);
  });

  it.each(["2014-13", "2014-02-30", "June 2014"])("rejects the invalid date %s", (date) => {
    expect(accepts({ date })).toBe(false);
  });

  it("rejects impossible values when they are given", () => {
    expect(accepts({ maxDepthMeters: -3 })).toBe(false);
    expect(accepts({ latitude: 120 })).toBe(false);
  });

  it.each(["00:00", "23:59"])("accepts the entry time %s", (entryTime) => {
    expect(accepts({ entryTime })).toBe(true);
  });

  it.each(["24:00", "9:30", "09:60"])("rejects the entry time %s", (entryTime) => {
    expect(accepts({ entryTime })).toBe(false);
  });

  it.each(["siteName", "notes", "place"])("rejects a blank %s, which should be left out", (key) => {
    expect(accepts({ [key]: "  " })).toBe(false);
    expect(accepts({ [key]: "Salt Pier" })).toBe(true);
  });

  it("catches values in the wrong unit", () => {
    expect(accepts({ minWaterTempCelsius: 300.15 })).toBe(false);
    expect(accepts({ maxWaterTempCelsius: 82 })).toBe(false);
    expect(accepts({ minWaterTempCelsius: -300 })).toBe(false);
    expect(accepts({ utcOffsetMinutes: -14_400 })).toBe(false);
    expect(accepts({ utcOffsetMinutes: 36_000 })).toBe(false);
    expect(accepts({ minWaterTempCelsius: -1.8, utcOffsetMinutes: 845 })).toBe(true);
  });

  it("rejects fields it doesn't know instead of dropping them", () => {
    expect(accepts({ maxDepthFeet: 60 })).toBe(false);
  });
});
