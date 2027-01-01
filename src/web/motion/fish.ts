import type { Dive } from "../../core/dive";

/** One fish. Pixels from the top left of the water, and pixels a second. */
export interface Fish {
  x: number;
  y: number;
  speedX: number;
  speedY: number;
  /** From -1, heading left, to 1. In between it is turning. */
  facing: number;
  /** Where in a stroke of its tail it is. */
  stroke: number;
  /** Its own place in the school, from -1 to 1 each way. */
  place: [across: number, down: number];
  isLarge: boolean;
}

/** The water they live in. */
export interface Water {
  width: number;
  /** How deep the water is at a distance from the left, and 0 where there is none. */
  floorAt: (x: number) => number;
  /** The widest stretch with room to swim. */
  room: [from: number, to: number];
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
const MARGIN = 20;
/** How far they stay from the middle of a word, across and down. The large one needs more. */
const AROUND_WORDS = { small: [38, 20], large: [58, 36] } as const;
/** How near a pointer may come. */
const SHY = 110;

/** Finds where in the water there is room, or nothing if there is none. */
export function waterOf(
  width: number,
  floorAt: Water["floorAt"],
  words: Spot[] = [],
): Water | undefined {
  let room: [number, number] = [0, 0];
  let start: number | undefined;
  for (let x = 0; x <= width; x += 4) {
    if (floorAt(x) < LEAST_WATER) start = undefined;
    else {
      start ??= x;
      if (x - start > room[1] - room[0]) room = [start, x];
    }
  }
  return room[1] - room[0] < 2 * LEAST_WATER ? undefined : { width, floorAt, room, words };
}

/** One large fish and a handful of small ones, fewer where there is less room. */
export function schoolIn(
  { width, room: [from, to], floorAt }: Water,
  random = Math.random,
): Fish[] {
  const between = (low: number, high: number) => low + random() * (high - low);
  const middle = (from + to) / 2;
  return Array.from({ length: width < 700 ? 6 : 8 }, (_, index) => ({
    x: middle + between(-30, 30),
    y: floorAt(middle) * between(0.35, 0.5),
    speedX: 20,
    speedY: 0,
    facing: 1,
    stroke: between(0, 9),
    place: [between(-1, 1), between(-1, 1)],
    isLarge: index === 0,
  }));
}

/** Moves the school on. Each fish follows a slow path through the water, away from its neighbours and the pointer. */
export function swim(school: Fish[], water: Water, time: number, seconds: number, pointer?: Spot) {
  const [from, to] = water.room;
  const middle = (from + to) / 2;
  const spread = water.width < 700 ? 36 : 64;
  for (const fish of school) {
    // The large one is elsewhere on the same path.
    const along = time * 0.13 + (fish.isLarge ? 2.2 : 0);
    const goalX = middle + (to - from) * 0.28 * Math.sin(along);
    const goalY =
      water.floorAt(goalX) * ((fish.isLarge ? 0.55 : 0.36) + 0.1 * Math.sin(along * 1.7));
    let pullX = (goalX + fish.place[0] * spread - fish.x) * 0.9;
    let pullY = (goalY + fish.place[1] * spread * 0.5 - fish.y) * 1.1;
    const flee = (x: number, y: number, near: number, strength: number) => {
      const [dx, dy] = [fish.x - x, fish.y - y];
      const distance = Math.hypot(dx, dy) || 1;
      if (distance >= near) return;
      pullX += (dx / distance) * (near - distance) * strength;
      pullY += (dy / distance) * (near - distance) * strength;
    };
    for (const other of school) if (other !== fish) flee(other.x, other.y, 24, 5);
    if (pointer) flee(pointer.x, pointer.y, SHY, fish.isLarge ? 5 : 12);
    fish.speedX += (pullX - fish.speedX * 1.3) * seconds;
    fish.speedY += (pullY - fish.speedY * 2) * seconds;
    fish.x += fish.speedX * seconds;
    fish.y += fish.speedY * seconds;

    const [across, down] = AROUND_WORDS[fish.isLarge ? "large" : "small"];
    for (const word of water.words) {
      const [dx, dy] = [fish.x - word.x, fish.y - word.y];
      const distance = Math.hypot(dx / across, dy / down) || 0.01;
      if (distance >= 1) continue;
      fish.x = word.x + dx / distance;
      fish.y = word.y + dy / distance;
    }

    // Never in the seabed, whatever it flees from.
    const margin = fish.isLarge ? 1.4 * MARGIN : MARGIN;
    if (water.floorAt(fish.x) < 2 * margin) {
      fish.x += Math.sign(middle - fish.x) * 90 * seconds;
      fish.speedX *= 0.9;
    }
    const lowest = Math.max(margin, water.floorAt(fish.x) - margin);
    const inside = Math.max(margin, Math.min(lowest, fish.y));
    if (inside !== fish.y) {
      fish.y = inside;
      fish.speedY = 0;
    }
    fish.stroke += seconds * (5 + Math.hypot(fish.speedX, fish.speedY) * 0.09);
    const turn = (fish.speedX > 0 ? 5 : -5) * seconds;
    fish.facing = Math.max(-1, Math.min(1, fish.facing + turn));
  }
}

/** Seen from the side, heading right, with the middle at 0. */
export const SMALL_FISH = "M10 0C6 -5 -2 -4.6 -7 -.8L-12 -5L-10.5 0L-12 5L-7 .8C-2 4.6 6 5 10 0Z";
export const ANGELFISH =
  "M13 1C10 -7 3 -11 -4 -12C-8 -15 -14 -20 -20 -21C-16 -15 -13 -9 -12 -4L-18 -6L-17 1L-18 8L-12 6C-13 11 -16 17 -20 23C-14 22 -8 17 -4 14C3 13 10 9 13 1Z";

/** The scientific names of angelfish start with one of these. */
const ANGELFISH_KINDS =
  /^(Pomacanthus|Holacanthus|Pygoplites|Centropyge|Chaetodontoplus|Genicanthus|Apolemichthys)\b/i;

/** Whether an angelfish was seen, by the diver's own words or by the species chosen for them. */
export const hasAngelfishIn = (wildlife: Dive["wildlife"] = []) =>
  wildlife.some(
    ({ name, species }) =>
      /\bangel ?fish/i.test(name) || ANGELFISH_KINDS.test(species?.latin ?? ""),
  );
