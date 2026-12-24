import { describe, expect, it } from "vitest";
import { distanceKm, type Position } from "./places";
import { pointAt, type RoutePoint, reachOf, routeOf, seenFrom, trackOf } from "./route";

/** 100 m east, then 60 m north, going down 20 m on the way east. */
const series = {
  depthMeters: { seconds: [0, 100, 200], values: [0, 20, 20] },
  route: { seconds: [0, 100, 200], east: [0, 100, 100], north: [0, 0, 60] },
};
const points = routeOf(series);
const rounded = (values: { x: number; y: number }[]) =>
  values.map(({ x, y }) => [Math.round(x) + 0, Math.round(y) + 0]);
const from = (turn: number, tilt: number) =>
  rounded(points.map((point) => seenFrom(point, { turn, tilt })));

describe("route", () => {
  it("is drawn around its middle, with the measured depth", () => {
    expect(points).toEqual([
      { second: 0, east: -50, north: -30, down: -10, depth: 0 },
      { second: 100, east: 50, north: -30, down: 10, depth: 20 },
      { second: 200, east: 50, north: 30, down: 10, depth: 20 },
    ]);
  });

  it("keeps its shape from above, with north at the top", () => {
    expect(from(0, 0)).toEqual([
      [-50, 30],
      [50, 30],
      [50, -30],
    ]);
  });

  it("turns, and shows the depth from the side", () => {
    // East is now at the top.
    expect(from(90, 0)).toEqual([
      [30, 50],
      [30, -50],
      [-30, -50],
    ]);
    expect(from(0, 90)).toEqual([
      [-50, -10],
      [50, 10],
      [50, 10],
    ]);
  });

  it("never reaches farther than it says", () => {
    const reach = reachOf(points);
    for (let turn = 0; turn < 360; turn += 30) {
      for (let tilt = 0; tilt <= 90; tilt += 15) {
        for (const point of points) {
          const { x, y } = seenFrom(point, { turn, tilt });
          expect(Math.hypot(x, y)).toBeLessThanOrEqual(reach + 1e-9);
        }
      }
    }
  });

  it("finds the place at a moment, but not in a gap or past the end", () => {
    expect(pointAt(points, 50)).toMatchObject({ east: 0, north: -30, down: 0 });
    expect(pointAt(points, 100)).toBe(points[1]);
    expect(pointAt(points, 201)).toBe(points[2]);
    expect(pointAt(points, 300)).toBeUndefined();
    const late: RoutePoint = { second: 900, east: 0, north: 0, down: 0, depth: 0 };
    expect(pointAt([...points, late], 500)).toBeUndefined();
  });

  it("draws a long route with fewer points, from the first to the last", () => {
    const seconds = Array.from({ length: 7001 }, (_, second) => second);
    const long = {
      depthMeters: { seconds, values: seconds.map(() => 10) },
      route: { seconds, east: seconds, north: seconds },
    };
    const drawn = routeOf(long).map(({ second }) => second);
    expect(drawn.length).toBeLessThan(505);
    expect([drawn[0], drawn.at(-1)]).toEqual([0, 7000]);
    expect(trackOf(long, [0, 89.999])[0]?.at(-1)?.[1]).toBe(90);
  });

  it("is empty without a route or a depth", () => {
    expect(routeOf({ depthMeters: series.depthMeters })).toEqual([]);
    expect(routeOf({ route: series.route })).toEqual([]);
  });

  it("keeps its size and direction on a map, near the equator and far from it", () => {
    for (const latitude of [0, -60]) {
      const start: Position = [10, latitude];
      const [track] = trackOf(
        { route: { seconds: [0, 1, 2], east: [0, 100, 0], north: [0, 0, 100] } },
        start,
      );
      const [first, east, north] = track as [Position, Position, Position];
      expect(first).toEqual(start);
      expect(distanceKm(first, east)).toBeCloseTo(0.1, 3);
      expect(distanceKm(first, north)).toBeCloseTo(0.1, 3);
      expect(east[0]).toBeGreaterThan(first[0]);
      expect(north[1]).toBeGreaterThan(first[1]);
    }
    expect(trackOf({}, [0, 0])).toEqual([]);
  });

  it("isn't drawn across a gap", () => {
    const route = { seconds: [0, 60, 900, 960], east: [0, 1, 2, 3], north: [0, 0, 0, 0] };
    expect(trackOf({ route }, [0, 0]).map(({ length }) => length)).toEqual([2, 2]);
  });
});
