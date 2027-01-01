import { distanceKm, type Position } from "../../core/places";
import cells from "./sea-cells.json";

/** Half a degree each, in rows from the north pole, each from the date line eastwards. */
const COLUMNS = 720;
const ROWS = 360;
const DEGREES = 0.5;

/** Narrow waters and canals, whose cells have land in the middle. Each lets a boat through from one end to the other. */
const PASSAGES: Position[][] = [
  // Gibraltar
  [
    [-6.25, 35.75],
    [-5.75, 35.75],
    [-5.25, 35.75],
    [-4.75, 35.75],
  ],
  // Dardanelles, Marmara and Bosporus
  [
    [25.75, 39.75],
    [26.25, 40.25],
    [26.75, 40.25],
    [27.25, 40.75],
    [27.75, 40.75],
    [28.25, 40.75],
    [28.75, 40.75],
    [29.25, 41.25],
    [29.25, 41.75],
  ],
  // Suez
  [
    [32.25, 31.75],
    [32.25, 31.25],
    [32.25, 30.75],
    [32.25, 30.25],
    [32.75, 29.75],
    [32.75, 29.25],
    [33.25, 28.75],
    [33.25, 28.25],
    [33.75, 27.75],
    [34.25, 27.25],
  ],
  // Gulf of Aqaba
  [
    [34.75, 29.25],
    [34.75, 28.75],
    [34.75, 28.25],
    [34.25, 27.75],
    [34.25, 27.25],
  ],
  // Bab-el-Mandeb
  [
    [42.25, 14.25],
    [42.75, 13.75],
    [43.25, 13.25],
    [43.25, 12.75],
    [43.75, 12.25],
  ],
  // Hormuz
  [
    [55.75, 26.25],
    [56.25, 26.75],
    [56.75, 26.25],
    [56.75, 25.75],
  ],
  // Panama
  [
    [-79.75, 9.75],
    [-79.75, 9.25],
    [-79.25, 8.75],
    [-79.25, 8.25],
  ],
  // Malacca and Singapore
  [
    [100.25, 3.75],
    [100.75, 2.75],
    [101.75, 2.25],
    [102.75, 1.75],
    [103.25, 1.25],
    [103.75, 1.25],
    [104.25, 1.25],
    [104.75, 1.75],
  ],
  // Into the Baltic
  [
    [10.75, 57.75],
    [11.25, 57.25],
    [11.25, 56.75],
    [11.75, 56.25],
    [10.75, 55.75],
    [10.75, 55.25],
    [11.25, 54.75],
    [11.75, 54.25],
    [12.25, 54.75],
    [13.25, 54.75],
  ],
  // Dover
  [
    [1.25, 50.75],
    [1.75, 51.25],
    [2.25, 51.75],
  ],
  // Messina
  [
    [15.75, 37.75],
    [15.75, 38.25],
    [15.25, 38.75],
  ],
];

let sea: Uint8Array | undefined;

const cellAt = ([lon, lat]: Position) => {
  const column = Math.floor(((((lon + 180) % 360) + 360) % 360) / DEGREES) % COLUMNS;
  const row = Math.max(0, Math.min(ROWS - 1, Math.floor((90 - lat) / DEGREES)));
  return row * COLUMNS + column;
};
const middleOf = (cell: number): Position => [
  ((cell % COLUMNS) + 0.5) * DEGREES - 180,
  90 - (Math.floor(cell / COLUMNS) + 0.5) * DEGREES,
];

/** Each run of cells is the other kind than the one before. The first is land. */
function seaCells() {
  if (sea) return sea;
  sea = new Uint8Array(ROWS * COLUMNS);
  let at = 0;
  for (const [index, length] of cells.entries()) {
    if (index % 2 === 1) sea.fill(1, at, at + length);
    at += length;
  }
  for (const passage of PASSAGES)
    for (const [index, to] of passage.entries()) {
      const from = passage[index - 1] ?? to;
      let before = cellAt(from);
      for (const cell of along(from, to)) {
        // Never only from corner to corner, which no route may pass.
        const down = Math.floor(cell / COLUMNS) - Math.floor(before / COLUMNS);
        sea[neighbour(before, down, 0)] = 1;
        sea[cell] = 1;
        before = cell;
      }
    }
  return sea;
}

/** The cells on a straight line on the map, the short way round. */
function along([lon, lat]: Position, [toLon, toLat]: Position) {
  const east = ((toLon - lon + 540) % 360) - 180;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(east), Math.abs(toLat - lat)) / 0.1));
  return Array.from({ length: steps + 1 }, (_, step) =>
    cellAt([lon + (east * step) / steps, lat + ((toLat - lat) * step) / steps]),
  );
}

/** A place further from open water than this can't be reached by boat, such as a lake. */
const MOST_KM = 75;

/** The cell of sea that is the closest to a place on the coast. */
function harbour(place: Position) {
  const open = seaCells();
  const cell = cellAt(place);
  let [nearest, least] = [-1, MOST_KM];
  for (let rows = -2; rows <= 2; rows++)
    for (let columns = -2; columns <= 2; columns++) {
      const one = neighbour(cell, rows, columns);
      const away = distanceKm(place, middleOf(one));
      if (open[one] && away < least) [nearest, least] = [one, away];
    }
  return nearest;
}

function neighbour(cell: number, rows: number, columns: number) {
  const row = Math.max(0, Math.min(ROWS - 1, Math.floor(cell / COLUMNS) + rows));
  return row * COLUMNS + (((cell % COLUMNS) + columns + COLUMNS) % COLUMNS);
}

const AROUND = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
  [-1, -1],
  [-1, 1],
  [1, -1],
  [1, 1],
] as const;

const RADIANS = Math.PI / 180;
const EARTH_KM = 6371;
/** Where there is ice for most of the year, a way counts as longer, so that no boat goes across the Arctic for a short cut. */
const ICY = { beyond: 67, times: 4 };
/** For each row: its sine and cosine, and how far it is to the next cell straight down, sideways and aslant. */
const LINES = Array.from({ length: ROWS }, (_, row) => {
  const degrees = 90 - (row + 0.5) * DEGREES;
  const latitude = degrees * RADIANS;
  const ice = Math.abs(degrees) > ICY.beyond ? ICY.times : 1;
  const down = DEGREES * RADIANS * EARTH_KM * ice;
  const side = down * Math.cos(latitude);
  return {
    sin: Math.sin(latitude),
    cos: Math.cos(latitude),
    down,
    side,
    both: Math.hypot(down, side),
  };
});

const lineOf = (cell: number) => LINES[Math.floor(cell / COLUMNS)] as (typeof LINES)[number];

/** Ways whose lengths differ by less than this, in kilometres, are as good as each other. */
const ABOUT = 10;

/**
 * A way by sea, from corner to corner. Undefined if there is none, such as to a lake. The corners are in the
 * middle of cells, so it ends a little off the coast.
 */
export function seaRoute(from: Position, to: Position): Position[] | undefined {
  const open = seaCells();
  const [start, end] = [harbour(from), harbour(to)];
  if (start < 0 || end < 0) return undefined;
  const last = lineOf(end);
  /** As the crow flies. */
  const left = (cell: number) => {
    const line = lineOf(cell);
    const turn = Math.cos(((cell - end) % COLUMNS) * DEGREES * RADIANS);
    return EARTH_KM * Math.acos(Math.min(1, line.sin * last.sin + line.cos * last.cos * turn));
  };
  const costs = new Float64Array(open.length).fill(Number.POSITIVE_INFINITY);
  const before = new Int32Array(open.length).fill(-1);
  const isDone = new Uint8Array(open.length);
  /** What to look at next, by how long the whole way would be. The shortest first. */
  const waiting: number[][] = [];
  const first = Math.floor(left(start) / ABOUT);
  waiting[first] = [start];
  costs[start] = 0;
  for (let at = first; at < waiting.length && !isDone[end]; at++)
    for (const cell of waiting[at] ?? []) {
      if (isDone[cell]) continue;
      isDone[cell] = 1;
      const line = lineOf(cell);
      for (const [rows, columns] of AROUND) {
        const other = neighbour(cell, rows, columns);
        if (!open[other] || isDone[other]) continue;
        // Not between two corners of land.
        if (
          rows &&
          columns &&
          !open[neighbour(cell, rows, 0)] &&
          !open[neighbour(cell, 0, columns)]
        )
          continue;
        const step = rows && columns ? line.both : rows ? line.down : line.side;
        const total = (costs[cell] ?? 0) + step;
        if (total >= (costs[other] ?? 0)) continue;
        costs[other] = total;
        before[other] = cell;
        const place = Math.max(at, Math.floor((total + left(other)) / ABOUT));
        waiting[place] ??= [];
        waiting[place].push(other);
      }
    }
  if (!isDone[end]) return undefined;
  const path: number[] = [];
  for (let cell = end; cell >= 0; cell = before[cell] ?? -1) path.push(cell);
  return straighten(path.reverse().map(middleOf), open);
}

/** Leaves out the corners that a straight line over sea can do without. */
function straighten(path: Position[], open: Uint8Array) {
  const isClear = (from: Position, to: Position) => along(from, to).every((cell) => open[cell]);
  const kept: Position[] = [];
  for (let at = 0, next = 0; next < path.length; at = next) {
    const corner = path[at] as Position;
    kept.push(corner);
    next = at + 1;
    for (let step = 64; step >= 1; step /= 2)
      for (let to = path[next + step]; to && isClear(corner, to); to = path[next + step])
        next += step;
  }
  return kept;
}
