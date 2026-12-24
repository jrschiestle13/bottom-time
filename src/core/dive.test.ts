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

  it("rejects fields it doesn't know instead of dropping them", () => {
    expect(accepts({ maxDepthFeet: 60 })).toBe(false);
  });
});
