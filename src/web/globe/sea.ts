import { distanceKm, type Position } from "../../core/places";
import cells from "./sea-cells.json";

/** Rows from the north pole, each from the date line eastwards. */
class Grid {
  readonly columns: number;
  readonly rows: number;
  constructor(readonly degrees: number) {
    this.columns = 360 / degrees;
    this.rows = 180 / degrees;
  }

  /** Runs of cells that alternate between no and yes, starting with no. */
  read(runs: number[]) {
    const cells = new Uint8Array(this.rows * this.columns);
    let at = 0;
    for (const [index, length] of runs.entries()) {
      if (index % 2 === 1) cells.fill(1, at, at + length);
      at += length;
    }
    return cells;
  }

  cellAt = ([lon, lat]: Position) => {
    const column = Math.floor(((((lon + 180) % 360) + 360) % 360) / this.degrees) % this.columns;
    const row = Math.max(0, Math.min(this.rows - 1, Math.floor((90 - lat) / this.degrees)));
    return row * this.columns + column;
  };

  rowOf = (cell: number) => Math.floor(cell / this.columns);

  middleOf = (cell: number): Position => [
    ((cell % this.columns) + 0.5) * this.degrees - 180,
    90 - (this.rowOf(cell) + 0.5) * this.degrees,
  ];

  neighbour(cell: number, rows: number, columns: number) {
    const row = Math.max(0, Math.min(this.rows - 1, this.rowOf(cell) + rows));
    return row * this.columns + (((cell % this.columns) + columns + this.columns) % this.columns);
  }
}

/** Cells whose middle is sea, for the way, and smaller ones with any sea in them, for its ends. */
const WIDE = new Grid(0.5);
const NARROW = new Grid(0.25);

const SIDES = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
] as const;
const AROUND = [...SIDES, [-1, -1], [-1, 1], [1, -1], [1, 1]] as const;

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

let open: Uint8Array | undefined;
let coast: Uint8Array | undefined;

/** All sea that the middle of the Atlantic can be reached from. */
function oceans() {
  if (open) return open;
  const sea = WIDE.read(cells.sea);
  for (const passage of PASSAGES)
    for (const [index, to] of passage.entries()) {
      const from = passage[index - 1] ?? to;
      let before = WIDE.cellAt(from);
      for (const cell of along(from, to)) {
        // Never only from corner to corner, which no route may pass.
        sea[WIDE.neighbour(before, WIDE.rowOf(cell) - WIDE.rowOf(before), 0)] = 1;
        sea[cell] = 1;
        before = cell;
      }
    }
  open = new Uint8Array(sea.length);
  const found = [WIDE.cellAt([-30, 0])];
  for (const cell of found)
    for (const [rows, columns] of SIDES) {
      const other = WIDE.neighbour(cell, rows, columns);
      if (!sea[other] || open[other]) continue;
      open[other] = 1;
      found.push(other);
    }
  return open;
}

/** The cells on a straight line on the map, the short way round. */
function along([lon, lat]: Position, [toLon, toLat]: Position) {
  const east = ((toLon - lon + 540) % 360) - 180;
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(east), Math.abs(toLat - lat)) / 0.1));
  return Array.from({ length: steps + 1 }, (_, step) =>
    WIDE.cellAt([lon + (east * step) / steps, lat + ((toLat - lat) * step) / steps]),
  );
}

/** The most cells of coast that are looked at to get out of a bay or a sound. */
const LARGEST_SOUND = 1500;

/** The way from a place on the coast out to open sea. Undefined if the place isn't on the coast, such as a lake. */
function wayOut(place: Position): Position[] | undefined {
  const ocean = oceans();
  coast ??= NARROW.read(cells.coast);
  const start = NARROW.cellAt(place);
  // Open sea counts too: a boat that is sent elsewhere can be in a canal, where there is no coast on the map.
  if (!coast[start] && !ocean[WIDE.cellAt(place)]) return undefined;
  const before = new Map([[start, -1]]);
  for (const cell of before.keys()) {
    if (ocean[WIDE.cellAt(NARROW.middleOf(cell))]) {
      const path: Position[] = [];
      for (let at = cell; at >= 0; at = before.get(at) ?? -1) path.unshift(NARROW.middleOf(at));
      return path;
    }
    if (before.size > LARGEST_SOUND) return undefined;
    for (const [rows, columns] of SIDES) {
      const other = NARROW.neighbour(cell, rows, columns);
      if (coast[other] && !before.has(other)) before.set(other, cell);
    }
  }
  return undefined;
}

/** Where there is ice for most of the year, a way counts as longer, so that no boat takes a short cut across the Arctic. */
const ICY = { beyond: 67, times: 4 };
/** How far it is to the next cell straight down, sideways and aslant, for each row. */
const STEPS = Array.from({ length: WIDE.rows }, (_, row) => {
  const here = WIDE.middleOf(row * WIDE.columns);
  const ice = Math.abs(here[1]) > ICY.beyond ? ICY.times : 1;
  const down = distanceKm([0, 0], [0, WIDE.degrees]) * ice;
  const side = distanceKm(here, [here[0] + WIDE.degrees, here[1]]) * ice;
  return { down, side, both: Math.hypot(down, side) };
});

/** Ways whose lengths differ by less than this, in kilometres, are as good as each other. */
const ABOUT = 10;

/** A way by sea, from corner to corner. Undefined if there is none, such as to a lake. */
export function seaRoute(from: Position, to: Position): Position[] | undefined {
  const [out, back] = [wayOut(from), wayOut(to)?.reverse()];
  const [leaves, arrives] = [out?.at(-1), back?.[0]];
  if (!out || !back || !leaves || !arrives) return undefined;
  const across = overOcean(WIDE.cellAt(leaves), WIDE.cellAt(arrives));
  return across && [...out, ...across.slice(1, -1), ...back];
}

function overOcean(start: number, end: number): Position[] | undefined {
  const open = oceans();
  const goal = WIDE.middleOf(end);
  /** As the crow flies. */
  const left = (cell: number) => distanceKm(WIDE.middleOf(cell), goal);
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
      const steps = STEPS[WIDE.rowOf(cell)];
      if (!steps) continue;
      for (const [rows, columns] of AROUND) {
        const other = WIDE.neighbour(cell, rows, columns);
        if (!open[other] || isDone[other]) continue;
        // Not between two corners of land.
        if (
          rows &&
          columns &&
          !open[WIDE.neighbour(cell, rows, 0)] &&
          !open[WIDE.neighbour(cell, 0, columns)]
        )
          continue;
        const step = rows && columns ? steps.both : rows ? steps.down : steps.side;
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
  return straighten(path.reverse().map(WIDE.middleOf), open);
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
