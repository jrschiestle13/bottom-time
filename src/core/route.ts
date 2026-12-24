import type { Position } from "./places";
import { GAP_SECONDS, valueAt } from "./profile";
import type { Series } from "./source";

/** Where the watch thinks the diver was, in metres from the middle of the route. */
export interface RoutePoint {
  second: number;
  east: number;
  north: number;
  down: number;
  /** As measured, for the colour. */
  depth: number;
}

/** Where the route is looked at from, in degrees. */
export interface View {
  /** 0 has north at the top. */
  turn: number;
  /** 0 is from above, 90 from the side. */
  tilt: number;
}

/** Every few metres for an ordinary dive, and few enough to turn smoothly. */
const MOST_POINTS = 500;

/** Which readings of a route to draw: all, or evenly spread ones and the last. */
function chosenOf({ seconds }: { seconds: number[] }): number[] {
  const step = Math.ceil(seconds.length / MOST_POINTS);
  return [...seconds.keys()].filter((index) => index % step === 0 || index === seconds.length - 1);
}

/** The route with the measured depths, around its own middle. Points without a depth are left out. */
export function routeOf({ route, depthMeters }: Series): RoutePoint[] {
  if (!route || !depthMeters) return [];
  const points = chosenOf(route).flatMap((index) => {
    const [second, east, north] = [route.seconds[index], route.east[index], route.north[index]];
    const depth = second === undefined ? undefined : valueAt(depthMeters, second);
    if (second === undefined || east === undefined || north === undefined || depth === undefined)
      return [];
    return [{ second, east, north, down: depth, depth }];
  });
  if (points.length < 2) return [];
  const centre = (key: "east" | "north" | "down") => {
    const values = points.map((point) => point[key]);
    return (Math.min(...values) + Math.max(...values)) / 2;
  };
  const [east, north, down] = [centre("east"), centre("north"), centre("down")];
  return points.map((point) => ({
    second: point.second,
    east: point.east - east,
    north: point.north - north,
    down: point.down - down,
    depth: point.depth,
  }));
}

/** Metres from the middle to the farthest point, so that the route fits however it is turned. */
export const reachOf = (points: RoutePoint[]) =>
  points.reduce((most, { east, north, down }) => Math.max(most, Math.hypot(east, north, down)), 1);

/** Flattens a point as seen from a view: metres to the right and downwards. No perspective, so lengths compare. */
export function seenFrom({ east, north, down }: RoutePoint, { turn, tilt }: View) {
  const [around, over] = [(turn * Math.PI) / 180, (tilt * Math.PI) / 180];
  const away = east * Math.sin(around) + north * Math.cos(around);
  return {
    x: east * Math.cos(around) - north * Math.sin(around),
    y: down * Math.sin(over) - away * Math.cos(over),
  };
}

/** The position is rarely read at the very start or end. This close to it, it is still the same place. */
const NEAR_SECONDS = 15;

/** Where the diver was at a moment, on a straight line between the points around it. */
export function pointAt(points: RoutePoint[], moment: number): RoutePoint | undefined {
  const next = points.findIndex(({ second }) => second >= moment);
  const [after, before] = [points[next], points[next - 1]];
  if (after?.second === moment) return after;
  if (!after || !before) {
    const nearest = after ?? points.at(-1);
    return nearest && Math.abs(nearest.second - moment) <= NEAR_SECONDS ? nearest : undefined;
  }
  if (after.second - before.second > GAP_SECONDS) return undefined;
  const part = (moment - before.second) / (after.second - before.second);
  const between = (key: "east" | "north" | "down" | "depth") =>
    before[key] + (after[key] - before[key]) * part;
  return {
    second: moment,
    east: between("east"),
    north: between("north"),
    down: between("down"),
    depth: between("depth"),
  };
}

/** Along a meridian. Close enough for a dive, wherever it is. */
const METERS_PER_DEGREE = 111_320;

/** How many metres a degree is to the east and to the north. */
export function metersPerDegree(latitude: number) {
  const narrower = Math.max(Math.cos((latitude * Math.PI) / 180), 0.01);
  return { east: METERS_PER_DEGREE * narrower, north: METERS_PER_DEGREE };
}

/** The route laid flat on a map, in parts where there is a gap. The watch measures it from where the dive started. */
export function trackOf({ route }: Series, [longitude, latitude]: Position): Position[][] {
  if (!route) return [];
  const perDegree = metersPerDegree(latitude);
  const parts: Position[][] = [];
  let before = Number.NEGATIVE_INFINITY;
  for (const index of chosenOf(route)) {
    const [second, east, north] = [route.seconds[index], route.east[index], route.north[index]];
    if (second === undefined || east === undefined || north === undefined) continue;
    if (second - before > GAP_SECONDS) parts.push([]);
    before = second;
    parts
      .at(-1)
      ?.push([
        longitude + east / perDegree.east,
        Math.min(90, Math.max(-90, latitude + north / perDegree.north)),
      ]);
  }
  return parts.filter(({ length }) => length > 1);
}
