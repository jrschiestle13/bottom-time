import { distanceKm, type Position } from "../../core/places";
import type { Scene } from "../motion/stage";

/** From the side, one dot for each mark. Those of the flag are F. */
const BOAT = ["..FF....", "..#.....", "..###...", "..#.#..#", "########", ".######."];
/** The sizes of a wide map and of a small one, in pixels: between the dots of the boat, and of one dot. */
const WIDE = { gap: 7.2, dot: 2.6 };
const NARROW = { gap: 5, dot: 1.7 };
/** How far it is between two dots of the wake, in gaps, and the seconds that each lasts. */
const WAKE_GAPS = 1.3;
const WAKE_LASTS = 1.8;
/** The seconds the boat needs for all of a way when the map isn't on its way too, and to fade at the end. */
const ALONE = 4;
const FADE = 0.7;
/** The seconds that it takes at least to come into sight or out of it. */
const QUICKEST_FADE = 0.3;
/** The boat goes with the dots of the land, which fade into pictures between these zoom levels. */
const [DOTS_TO, GONE_AT] = [3, 4.6];
/** How far from the middle of the globe the boat begins to fade, and is gone, in kilometres. Further out is the edge. */
const [EDGE, OUT_OF_SIGHT] = [6400, 7200];

/** The parts of a map that a boat needs. */
export interface Chart {
  project: (position: Position) => { x: number; y: number };
  getZoom: () => number;
  getCenter: () => { lng: number; lat: number };
  /** Whether it is flying to what was chosen. */
  isFlying: () => boolean;
}

/** A way by sea that can be asked where its parts are. */
export class Way {
  private lengths: number[] = [];
  readonly km: number;
  constructor(private corners: Position[]) {
    let km = 0;
    for (const [index, corner] of corners.entries()) {
      km += distanceKm(corners[index - 1] ?? corner, corner);
      this.lengths.push(km);
    }
    this.km = km;
  }

  /** From 0, its start, to 1. */
  at(part: number): Position {
    const km = Math.max(0, Math.min(1, part)) * this.km;
    const next = Math.max(
      1,
      this.lengths.findIndex((length) => length >= km),
    );
    const [from, to] = [this.corners[next - 1], this.corners[next]];
    if (!from || !to) return this.corners[0] as Position;
    const [start, end] = [this.lengths[next - 1] ?? 0, this.lengths[next] ?? 0];
    const done = end > start ? (km - start) / (end - start) : 1;
    const east = ((to[0] - from[0] + 540) % 360) - 180;
    return [from[0] + east * done, from[1] + (to[1] - from[1]) * done];
  }
}

/** A boat that keeps up with the map on its way to a place, and goes on by itself if the map is stopped. */
export function voyage(
  way: Way,
  chart: Chart,
  {
    show,
    onMove,
    onDone,
  }: {
    /** How much of it can be seen, from 0 to 1. */
    show: (part: number) => void;
    onMove: (position: Position) => void;
    onDone: () => void;
  },
  /** More than 0 if it was on its way to somewhere else. */
  alreadySeen = 0,
): Scene {
  const middle = (): Position => {
    const { lng, lat } = chart.getCenter();
    return [lng, lat];
  };
  const goal = way.at(1);
  const atFirst = distanceKm(middle(), goal);
  let [part, time, left, turned, width] = [0, 0, FADE, 1, 0];
  let facing = 0;
  let seen = alreadySeen;
  let wake: { position: Position; age: number }[] = [];
  let isDone = false;
  /** From 0 to 1, by how far it is from the edge of the globe. */
  const inSight = (position: Position) =>
    Math.max(
      0,
      Math.min(1, (OUT_OF_SIGHT - distanceKm(middle(), position)) / (OUT_OF_SIGHT - EDGE)),
    );

  return {
    resize(wide) {
      width = wide;
    },
    step(seconds) {
      if (isDone) return;
      time += seconds;
      if (chart.isFlying() && atFirst > 0)
        part = Math.max(part, 1 - distanceKm(middle(), goal) / atFirst);
      else part = Math.min(1, part + seconds / ALONE);
      if (part > 0.995) left -= seconds;
      const here = way.at(part);
      onMove(here);
      for (const dot of wake) dot.age += seconds;
      wake = wake.filter(({ age }) => age < WAKE_LASTS);
      const now = chart.project(here);
      const last = wake.at(-1);
      const before = last && chart.project(last.position);
      const { gap } = width < 700 ? NARROW : WIDE;
      if (!before || Math.hypot(now.x - before.x, now.y - before.y) > gap * WAKE_GAPS)
        wake.push({ position: here, age: 0 });
      // The way it goes on the screen, unless that is straight up or down.
      const ahead = chart.project(way.at(part + 0.02)).x - now.x;
      const isNew = facing === 0;
      if (Math.abs(ahead) > 1 || isNew) facing = ahead < 0 ? -1 : 1;
      if (isNew) turned = facing;
      turned += (facing - turned) * Math.min(1, seconds * 7);
      const inDots = Math.min(1, (GONE_AT - chart.getZoom()) / (GONE_AT - DOTS_TO));
      // Never at once, however fast the map goes.
      const most = seconds / QUICKEST_FADE;
      const wanted = Math.max(0, Math.min(inDots, left / FADE, inSight(here)));
      seen += Math.max(-most, Math.min(most, wanted - seen));
      show(seen);
      if (left <= 0) {
        isDone = true;
        onDone();
      }
    },
    isEmpty: () => isDone,
    draw(pen, colour) {
      const { gap, dot } = width < 700 ? NARROW : WIDE;
      const circle = (x: number, y: number, radius: number) => {
        pen.beginPath();
        pen.arc(x, y, radius, 0, 2 * Math.PI);
        pen.fill();
      };
      pen.fillStyle = colour("--ink");
      for (const { position, age } of wake) {
        if (inSight(position) === 0) continue;
        const { x, y } = chart.project(position);
        circle(x, y, dot * 0.85 * Math.sqrt(1 - age / WAKE_LASTS));
      }
      const { x, y } = chart.project(way.at(part));
      pen.translate(x, y + Math.sin(time * 2) * 1.1);
      pen.rotate(Math.sin(time * 1.5) * 0.05);
      // Water around it first, so that it stays clear of the dots of the land.
      for (const isWater of [true, false])
        for (const [row, marks] of BOAT.entries())
          for (const [column, mark] of [...marks].entries()) {
            if (mark === ".") continue;
            pen.fillStyle = colour(isWater ? "--bg" : mark === "F" ? "--signal" : "--ink");
            const across = (column - (marks.length - 1) / 2) * gap * turned;
            circle(across, (row - BOAT.length + 1) * gap, isWater ? gap * 1.05 : dot);
          }
    },
  };
}
