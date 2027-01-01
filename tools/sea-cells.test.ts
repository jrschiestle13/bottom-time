import { describe, expect, it } from "vitest";
import { cellsOf, type Land } from "./sea-cells.ts";

/** Land from 10 to 20 degrees east and from 30 to 40 north, with a lake or bay cut out of it. */
const LAND: Land = {
  features: [
    {
      geometry: {
        type: "Polygon",
        coordinates: [
          [
            [10, 30],
            [20, 30],
            [20, 40],
            [10, 40],
            [10, 30],
          ],
          [
            [14.1, 34.1],
            [14.2, 34.1],
            [14.2, 34.2],
            [14.1, 34.2],
            [14.1, 34.1],
          ],
        ],
      },
    },
  ],
};

describe("the cells of the sea", () => {
  const { sea, coast } = cellsOf(LAND);
  const isIn = (runs: number[], degrees: number, [lon, lat]: [number, number]) => {
    const cell =
      Math.floor((90 - lat) / degrees) * (360 / degrees) + Math.floor((lon + 180) / degrees);
    let left = cell;
    let run = 0;
    while (left >= (runs[run] ?? 0)) left -= runs[run++] ?? 0;
    return run % 2 === 1;
  };

  it("cover the whole world", () => {
    const sum = (runs: number[]) => runs.reduce((all, length) => all + length, 0);
    expect(sum(sea)).toBe(720 * 360);
    expect(sum(coast)).toBe(1440 * 720);
  });

  it("tell sea from land", () => {
    expect(isIn(sea, 0.5, [15.2, 35.2])).toBe(false);
    expect(isIn(sea, 0.5, [9.7, 35.2])).toBe(true);
    expect(isIn(sea, 0.5, [20.3, 35.2])).toBe(true);
    expect(isIn(sea, 0.5, [15.2, 29.7])).toBe(true);
    expect(isIn(sea, 0.5, [-179.9, 89.9])).toBe(true);
  });

  it("find a little water in a small cell", () => {
    expect(isIn(coast, 0.25, [14.15, 34.15])).toBe(true);
    expect(isIn(coast, 0.25, [14.4, 34.15])).toBe(false);
  });
});
