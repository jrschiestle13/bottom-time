import { describe, expect, it } from "vitest";
import { formatMoment, peakOf, runsOf, valueAt } from "./profile";

const readings = { seconds: [0, 10, 20, 500, 510], values: [0, 5, 3, 8, 6] };

describe("readings over time", () => {
  it.each([
    [0, 0],
    [4, 2],
    [10, 5],
    [15, 4],
    [510, 6],
  ])("knows the value at %s seconds", (moment, value) => {
    expect(valueAt(readings, moment)).toBeCloseTo(value);
  });

  it("makes nothing up outside the readings or in a gap", () => {
    for (const moment of [-1, 300, 511]) expect(valueAt(readings, moment)).toBeUndefined();
    expect(valueAt({ seconds: [], values: [] }, 0)).toBeUndefined();
  });

  it("draws a gap as a gap", () => {
    expect(runsOf(readings).map((run) => run.length)).toEqual([3, 2]);
    expect(runsOf({ seconds: [], values: [] })).toEqual([]);
  });

  it("finds the deepest moment", () => {
    expect(peakOf(readings)).toBe(500);
    expect(peakOf({ seconds: [], values: [] })).toBe(0);
  });

  it("writes moments like a dive computer", () => {
    expect([0, 65, 6750].map(formatMoment)).toEqual(["0:00", "1:05", "112:30"]);
  });
});
