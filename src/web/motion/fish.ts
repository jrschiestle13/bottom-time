import { type Kind, SMALL } from "./kinds";

/** One fish, or another animal. Pixels from the top left of the water, and pixels a second. */
export interface Fish {
  kind: Kind;
  x: number;
  y: number;
  speedX: number;
  speedY: number;
  /** The side it leaves by: -1 for the left, 1 for the right. */
  heading: number;
  /** From -1, turned left, to 1. In between it is turning. */
  facing: number;
  /** Where in a stroke of its tail it is. */
  stroke: number;
  /** How deep it swims if nothing is in the way. */
  lane: number;
  /** In pixels a second, when nothing is near. */
  pace: number;
  size: number;
}

/** The water they cross. */
export interface Water {
  width: number;
  /** How deep the water is at a distance from the left, and 0 where there is none. */
  floorAt: (x: number) => number;
  /** How deep it is for at least half of the stretch with room. */
  depth: number;
  /** The middle of each word written on it, which they swim around. */
  words: Spot[];
}

export interface Spot {
  x: number;
  y: number;
}

/** Shallower than this on the screen is no place for a fish. */
const LEAST_WATER = 60;
/** How far they keep from the surface and the seabed. */
const MARGIN = 8;
/** Half of the room a word takes, across and down. */
const WORD = [26, 13] as const;
/** How near a pointer may come. */
const SHY = 110;
/** How many seconds ahead they see what is in the way. */
const AHEAD = 4;
/** How many seconds it takes to get from one side of a word to the other. */
const TO_PASS = 1.5;
/** A window narrower than this has less room. */
const NARROW = 700;

/** The seconds until the next ones come, at the least and at the most. */
const WAIT = { narrow: [5, 17], wide: [9, 26] } as const;
/** How many groups can be there together. */
const MOST_GROUPS = { narrow: 2, wide: 3 } as const;
/** How often the next ones only come some time after the water is empty. Slow ones would always overlap otherwise. */
const PAUSE_CHANCE = 0.4;
/** How many seconds it is empty then. */
const PAUSE = [3, 9] as const;
/** How often it is something that was seen on the dive, if anything was. */
const SEEN_CHANCE = 0.6;

/** Finds whether there is room in the water, or nothing if there is none. */
export function waterOf(
  width: number,
  floorAt: Water["floorAt"],
  words: Spot[] = [],
): Water | undefined {
  let room: number[] = [];
  let stretch: number[] = [];
  for (let x = 0; x <= width; x += 4) {
    const floor = floorAt(x);
    if (floor < LEAST_WATER) stretch = [];
    else {
      stretch.push(floor);
      if (stretch.length > room.length) room = stretch;
    }
  }
  if ((room.length - 1) * 4 < 2 * LEAST_WATER) return;
  const depth = room.toSorted((a, b) => a - b)[Math.floor(room.length / 2)] as number;
  return { width, floorAt, depth, words };
}

/** Whether everything from here to the side is too shallow to show what swims below `top`. */
function isHidden({ width, floorAt }: Water, from: number, side: number, top: number): boolean {
  const start = side > 0 ? Math.max(0, from) : Math.min(width, from);
  for (let x = start; x >= 0 && x <= width; x += side * 8) if (floorAt(x) > top) return false;
  return true;
}

/** A group of one kind, all still out of sight on one side. */
export function groupOf(kind: Kind, water: Water, random = Math.random): Fish[] {
  const between = ([low, high]: readonly [number, number]) => low + random() * (high - low);
  const isNarrow = water.width < NARROW;
  const heading = random() < 0.5 ? -1 : 1;
  // Plain fish come in more sizes, as they stand for many species.
  const about = (isNarrow ? 0.8 : 1) * between(kind === SMALL ? [0.9, 1.7] : [0.9, 1.1]);
  const size = Math.min(about, (water.depth * 0.45) / kind.high);
  const [long, high] = [kind.long * size, kind.high * size];
  const lane = water.depth * between(kind.level);
  // Crossing a wide window shouldn't take all day.
  const pace =
    kind.speed * between([0.85, 1.15]) * Math.max(0.8, Math.min(1.4, water.width / 1000));
  const count = Math.floor(between([kind.group[0], kind.group[1] + 1]));
  const school = Array.from({ length: count }, (_, index) => ({
    kind,
    // One behind the other, in a loose bunch.
    x: -heading * long * (0.6 + index * between([0.5, 0.9])),
    y: lane,
    speedX: heading * pace,
    speedY: 0,
    heading,
    facing: heading,
    stroke: between([0, 2 * Math.PI]),
    lane: lane + (index === 0 ? 0 : (index % 2 ? 1 : -1) * high * between([0.6, 1.4])),
    pace: pace * between([0.95, 1.05]),
    size: size * between([0.9, 1.05]),
  }));
  // Behind the slope, but no further than it takes to hide them all, or it would be long before they show.
  const top = Math.min(...school.map((fish) => fish.lane)) - 0.55 * high;
  const side = heading < 0 ? water.width : 0;
  let edge = side;
  while (edge >= 0 && edge <= water.width && isHidden(water, edge + heading * 8, -heading, top))
    edge += heading * 8;
  // Nothing of it would show anywhere, so it may as well come from the side.
  if (edge < 0 || edge > water.width) edge = side;
  for (const fish of school) fish.x += edge;
  return school;
}

/** Where a fish should be to get past everything that is near or ahead of it. */
function wayFor({ kind, size, x, heading, pace, lane, y }: Fish, water: Water): number {
  const half = (kind.high * size) / 2;
  const [reach, ahead] = [(kind.long * size) / 2, pace * AHEAD];
  const deep = lane + half + MARGIN;
  // The sides of the water are no obstacle: it comes and goes behind the slopes. A hill between them is.
  const isPast = (from: number, step: number) => {
    for (let at = from; at >= 0 && at <= water.width; at += step)
      if (water.floorAt(at) > deep) return true;
    return false;
  };
  let lowest = Number.POSITIVE_INFINITY;
  for (let by = -reach; by <= reach + ahead; by += 8) {
    const at = x + by * heading;
    const floor = water.floorAt(at);
    if (floor < lowest && floor <= deep && isPast(at, -8) && isPast(at, 8)) lowest = floor;
  }
  const highest = half + MARGIN;
  const inWater = (way: number) => Math.max(highest, Math.min(lowest - half - MARGIN, way));
  const clear = half + WORD[1];
  const near: (Spot & { isBeside: boolean })[] = [];
  for (const word of water.words) {
    const before = (word.x - x) * heading - reach - WORD[0];
    if (before < ahead && before > -2 * (reach + WORD[0]))
      near.push({ ...word, isBeside: before < pace * TO_PASS });
  }
  const wish = inWater(lane);
  const isFree = (way: number) => near.every((word) => Math.abs(word.y - way) >= clear - 0.01);
  // It is too late to get to the other side of a word that it is already beside.
  const isInTime = (way: number) =>
    near.every((word) => !word.isBeside || way > word.y === y > word.y);
  const ways = [wish, lane, ...near.flatMap((word) => [word.y - clear, word.y + clear])]
    .filter((way) => way >= highest && isFree(way))
    // The least of a detour from where it wants to be and where it is.
    .sort((a, b) => Math.abs(a - wish) + Math.abs(a - y) - Math.abs(b - wish) - Math.abs(b - y));
  // Rather behind a hill than over a word.
  return (
    ways.find((way) => inWater(way) === way && isInTime(way)) ??
    ways.find(isInTime) ??
    ways[0] ??
    wish
  );
}

/** Moves them on, around words and hills, and away from each other and the pointer. */
export function swim(school: Fish[], water: Water, seconds: number, pointer?: Spot) {
  for (const fish of school) {
    const { kind, size } = fish;
    let pullX = (fish.heading * fish.pace - fish.speedX) * 1.5;
    let pullY = (wayFor(fish, water) - fish.y) * 5;
    for (const other of school) {
      if (other === fish) continue;
      const near = ((kind.high * size + other.kind.high * other.size) / 2) * 1.1;
      const [dx, dy] = [fish.x - other.x, fish.y - other.y];
      const distance = Math.hypot(dx, dy) || 1;
      if (distance < near) pullY += (dy / distance) * (near - distance) * 0.5;
    }
    if (pointer) {
      const [dx, dy] = [fish.x - pointer.x, fish.y - pointer.y];
      const distance = Math.hypot(dx, dy) || 1;
      if (distance < SHY) {
        // Small ones are more easily scared.
        const fear = (SHY - distance) * (kind.long * size > 60 ? 4 : 9);
        pullX += (dx / distance) * fear;
        pullY += (dy / distance) * fear;
        // Held up by it, so back to where it came from.
        const isAhead = dx * fish.heading < 0;
        if (isAhead && fish.speedX * fish.heading < fish.pace * 0.2) fish.heading *= -1;
      }
    }
    fish.speedX += pullX * seconds;
    fish.speedY += (pullY - fish.speedY * 4) * seconds;
    fish.x += fish.speedX * seconds;
    fish.y += fish.speedY * seconds;
    const highest = (kind.high * size) / 2;
    if (fish.y < highest) {
      fish.y = highest;
      fish.speedY = Math.max(0, fish.speedY);
    }
    const hurry = Math.min(3, Math.max(1, Math.abs(fish.speedX) / fish.pace));
    fish.stroke += seconds * 2 * Math.PI * kind.beat * hurry;
    fish.facing = Math.max(-1, Math.min(1, fish.facing + fish.heading * 4 * seconds));
  }
}

/** Whether it has left the water, by one of its sides or behind the slope there. */
const isGone = ({ x, y, heading, kind, size }: Fish, water: Water) =>
  isHidden(water, x - heading * kind.long * size * 0.6, heading, y - 0.55 * kind.high * size);

/** What comes by: now this, now that, and at times nothing. */
export class Passage {
  readonly groups: Fish[][] = [];
  private wait = 0.3;
  private isPausing = false;
  private before: Kind | undefined;

  constructor(
    private water: Water,
    /** What was seen on the dive. Nothing else comes, except for plain small fish. */
    private seen: Kind[],
    private random = Math.random,
  ) {}

  step(seconds: number, pointer?: Spot) {
    const { groups, water, random } = this;
    const size = water.width < NARROW ? "narrow" : "wide";
    if (!this.isPausing || groups.length === 0) this.wait -= seconds;
    if (this.wait <= 0 && groups.length < MOST_GROUPS[size]) {
      groups.push(groupOf(this.choose(), water, random));
      this.isPausing = random() < PAUSE_CHANCE;
      const [least, most] = this.isPausing ? PAUSE : WAIT[size];
      this.wait = least + random() * (most - least);
    }
    // Those of another group pass in front or behind.
    for (const group of groups) swim(group, water, seconds, pointer);
    for (let index = groups.length - 1; index >= 0; index--)
      if (groups[index]?.every((fish) => isGone(fish, water))) groups.splice(index, 1);
  }

  private choose(): Kind {
    const { seen, before, random } = this;
    const others = seen.filter((kind) => kind !== before);
    // Something that was seen comes first. After that, never the same of them twice in a row.
    const isSeen = !before || random() < SEEN_CHANCE;
    const kind = (isSeen && others[Math.floor(random() * others.length)]) || SMALL;
    this.before = kind;
    return kind;
  }
}
