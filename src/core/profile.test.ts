import { describe, expect, it } from "vitest";
import {
  formatMoment,
  formatNoDeco,
  hasLine,
  middleOfWater,
  peakOf,
  runsOf,
  until,
  valueAt,
} from "./profile";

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

  it("finds the widest water below a depth, but never in a gap", () => {
    const seconds = [0, 60, 120, 1000, 1060, 1120, 1180, 1240];
    const values = [0, 20, 20, 20, 20, 20, 20, 5];
    expect(middleOfWater({ seconds, values }, 10)).toBeUndefined();
    const steady = { seconds: [0, 100, 200, 300, 400], values: [0, 20, 20, 20, 5] };
    expect(middleOfWater(steady, 10)).toBe(200);
    expect(middleOfWater(steady, 20)).toBeUndefined();
  });

  it("knows when there is nothing to draw", () => {
    expect(hasLine(readings)).toBe(true);
    expect(hasLine({ seconds: [0, 600, 1200], values: [1, 2, 3] })).toBe(false);
    expect(hasLine({ seconds: [5, 5], values: [1, 2] })).toBe(false);
    expect(hasLine(undefined)).toBe(false);
  });

  it("leaves out what came later", () => {
    expect(until(20, readings)).toEqual({ seconds: [0, 10, 20], values: [0, 5, 3] });
    expect(until(900, readings)).toEqual(readings);
  });

  it("writes moments like a dive computer", () => {
    expect([0, 65, 6750].map(formatMoment)).toEqual(["0:00", "1:05", "112:30"]);
  });
});

it("never promises more no-deco time than there is", () => {
  expect(formatNoDeco(6000)).toBe("over 99 min");
  expect(formatNoDeco(5999)).toBe("99 min");
  expect(formatNoDeco(119)).toBe("1 min");
  expect(formatNoDeco(0)).toBe("0 min");
});
