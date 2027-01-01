import { describe, expect, it, vi } from "vitest";
import { distanceKm, type Position } from "../../core/places";
import { seaRoute } from "./sea";
import { type Chart, voyage, Way } from "./voyage";

// Well known places on the coast, none of them from a log.
const MIAMI: Position = [-80.13, 25.77];
const LIMA: Position = [-77.15, -12.06];
const ATHENS: Position = [23.62, 37.93];
const MUMBAI: Position = [72.82, 18.93];
const SUVA: Position = [178.43, -18.14];
const APIA: Position = [-171.76, -13.82];
const ODESA: Position = [30.75, 46.49];
const STOCKHOLM: Position = [18.9, 59.3];
const SEWARD: Position = [-149.4, 60.0];
const REYKJAVIK: Position = [-21.95, 64.16];
const LONGYEARBYEN: Position = [15.6, 78.23];
const ROTTERDAM: Position = [4.0, 51.98];
const TOKYO: Position = [139.8, 35.55];
const GENEVA: Position = [6.15, 46.2];

const lengthOf = (route: Position[] | undefined) => new Way(route ?? []).km;

describe("a way by sea", () => {
  it.each([
    ["the Panama canal", MIAMI, LIMA, 1.35],
    ["the Suez canal", ATHENS, MUMBAI, 1.35],
    ["the date line", SUVA, APIA, 1.1],
  ])("takes %s", (_, from, to, atMost) => {
    const direct = distanceKm(from, to);
    const km = lengthOf(seaRoute(from, to));
    expect(km).toBeGreaterThan(direct * 0.9);
    expect(km).toBeLessThan(direct * atMost);
  });

  it("gets out of seas behind narrow waters", () => {
    expect(seaRoute(ODESA, STOCKHOLM)).toBeDefined();
  });

  it("goes around land, and ends near the coast", () => {
    const route = seaRoute(ATHENS, STOCKHOLM) ?? [];
    // Around Spain and through the Channel or around Scotland, and not across the Alps.
    expect(lengthOf(route)).toBeGreaterThan(5000);
    expect(distanceKm(route[0] as Position, ATHENS)).toBeLessThan(75);
    expect(distanceKm(route.at(-1) as Position, STOCKHOLM)).toBeLessThan(75);
  });

  /** Every place on a way, about 100 km apart. */
  const pointsOf = (route: Position[] | undefined) => {
    expect(route).toBeDefined();
    const way = new Way(route ?? []);
    const count = Math.ceil(way.km / 100);
    return Array.from({ length: count + 1 }, (_, index) => way.at(index / count));
  };

  it("isn't a short cut through the ice", () => {
    const points = pointsOf(seaRoute(SEWARD, REYKJAVIK));
    expect(Math.max(...points.map(([, latitude]) => latitude))).toBeLessThan(67);
    // Still, Spitsbergen can be reached.
    expect(seaRoute(LONGYEARBYEN, ATHENS)).toBeDefined();
  });

  it.each([
    ["Suez", ATHENS, MUMBAI],
    ["Panama", MIAMI, LIMA],
    ["the Bosporus", ODESA, ATHENS],
  ] as [string, Position, Position][])(
    "can start from everywhere on a way through %s",
    (_, from, to) => {
      const way = new Way(seaRoute(from, to) ?? []);
      for (let part = 0; part <= 1; part += 0.005)
        expect(seaRoute(way.at(part), from), String(way.at(part))).toBeDefined();
    },
  );

  it("doesn't cross Siberia", () => {
    const inside = pointsOf(seaRoute(ROTTERDAM, TOKYO)).filter(
      ([lon, lat]) => lon > 60 && lon < 130 && lat > 45,
    );
    expect(inside).toEqual([]);
  });

  it.each([
    ["Vancouver, behind an island", [-123.25, 49.34]],
    ["Seattle, in a sound", [-122.39, 47.59]],
    ["Patras, in a gulf", [21.73, 38.25]],
    ["Narvik, in a fjord", [17.42, 68.44]],
    ["Helsinki", [24.96, 60.15]],
  ] as [string, Position][])("gets out of %s", (_, place) => {
    expect(seaRoute(place, MIAMI)).toBeDefined();
  });

  it.each([
    ["Lake Geneva", GENEVA],
    ["a lake 40 km from the coast", [-85.95, 30.77]],
    ["the Caspian Sea", [50.3, 40.3]],
  ] as [string, Position][])("isn't there for %s", (_, place) => {
    expect(seaRoute(place, ATHENS)).toBeUndefined();
    expect(seaRoute(ATHENS, place)).toBeUndefined();
  });
});

describe("a boat", () => {
  const way = new Way([
    [170, 0],
    [-170, 0],
    [-170, 10],
  ]);

  it("knows where each part of its way is, also over the date line", () => {
    expect(way.at(0)).toEqual([170, 0]);
    expect(way.at(1 / 3)[0]).toBeCloseTo(180);
    expect(way.at(1)).toEqual([-170, 10]);
  });

  const sail = (isFlying: () => boolean, zoom = 1.5, alreadySeen = 0) => {
    let center: Position = [170, 0];
    const chart: Chart = {
      project: ([lon, lat]) => ({ x: lon, y: lat }),
      getZoom: () => zoom,
      getCenter: () => ({ lng: center[0], lat: center[1] }),
      isFlying,
    };
    const told = { show: vi.fn(), onMove: vi.fn(), onDone: vi.fn() };
    const scene = voyage(way, chart, told, alreadySeen);
    scene.resize(1000, 800);
    return {
      ...told,
      run: (seconds: number) => {
        for (let time = 0; time < seconds; time += 0.02) scene.step(0.02);
      },
      move: (to: Position) => {
        center = to;
      },
    };
  };

  it("goes as far as the map does", () => {
    const { run, move, onMove, onDone } = sail(() => true);
    run(1);
    expect(onMove.mock.lastCall?.[0]).toEqual([170, 0]);
    move([-170, 10]);
    run(0.1);
    expect(onMove.mock.lastCall?.[0]).toEqual([-170, 10]);
    expect(onDone).not.toHaveBeenCalled();
    run(1);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("gets there by itself when the map is stopped", () => {
    const { run, onDone } = sail(() => false);
    run(3);
    expect(onDone).not.toHaveBeenCalled();
    run(3);
    expect(onDone).toHaveBeenCalledOnce();
  });

  it("is seen only as long as the land is in dots, and not on the far side", () => {
    const close = sail(() => true, 8);
    close.run(0.5);
    expect(close.show.mock.lastCall?.[0]).toBe(0);
    const far = sail(() => true);
    far.run(0.5);
    expect(far.show.mock.lastCall?.[0]).toBe(1);
    far.move([0, 0]);
    far.run(0.5);
    expect(far.show.mock.lastCall?.[0]).toBe(0);
  });

  it("goes by itself when the map is there already", () => {
    const { run, move, onMove } = sail(() => true);
    move([-170, 10]);
    run(1);
    for (const [[lon, lat]] of onMove.mock.calls) expect(Number.isFinite(lon + lat)).toBe(true);
  });

  it("comes into sight slowly, but stays there when it is sent elsewhere", () => {
    const first = sail(() => true);
    first.run(0.02);
    expect(first.show.mock.lastCall?.[0]).toBeLessThan(0.2);
    const redirected = sail(() => true, 1.5, 1);
    redirected.run(0.02);
    expect(redirected.show.mock.lastCall?.[0]).toBe(1);
  });
});
