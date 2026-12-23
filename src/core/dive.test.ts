import { describe, expect, it } from "vitest";
import { diveSchema } from "./dive";

describe("diveSchema", () => {
  it("accepts a dive with no details at all", () => {
    expect(diveSchema.safeParse({ id: "1" }).success).toBe(true);
  });

  it.each(["2014", "2014-06", "2014-06-21"])("accepts the partial date %s", (date) => {
    expect(diveSchema.safeParse({ id: "1", date }).success).toBe(true);
  });

  it.each(["2014-13", "2014-02-30", "June 2014"])("rejects the invalid date %s", (date) => {
    expect(diveSchema.safeParse({ id: "1", date }).success).toBe(false);
  });

  it("rejects impossible values when they are given", () => {
    expect(diveSchema.safeParse({ id: "1", maxDepthMeters: -3 }).success).toBe(false);
    expect(diveSchema.safeParse({ id: "1", latitude: 120 }).success).toBe(false);
  });
});
