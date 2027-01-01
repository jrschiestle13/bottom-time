import { expect, it } from "vitest";
import { waterBeside } from "./WaterColumn";

it("tells the water beside a column from no water and from the edge of the window", () => {
  const dives = [{ maxDepthMeters: 12 }, { maxDepthMeters: 30 }, {}, { maxDepthMeters: 8 }];
  expect(dives.map((_, index) => waterBeside(dives, index))).toEqual([
    [undefined, 30],
    [12, 0],
    [30, 8],
    [0, undefined],
  ]);
});
