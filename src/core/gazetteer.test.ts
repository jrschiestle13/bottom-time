import { describe, expect, it } from "vitest";
import { CLOSEST, readFound } from "./gazetteer";

const result = (name: string, lat: string, lon: string, boundingbox?: string[]) => ({
  display_name: name,
  lat,
  lon,
  boundingbox,
});

describe("reading places by name", () => {
  it("shows all of an island, and goes close to a single spot", () => {
    const [island, spot] = readFound([
      result("Bonaire", "12.168", "-68.247", ["12.0247", "12.3121", "-68.4209", "-68.1954"]),
      result("Blue Hole", "28.5723", "34.5373", ["28.57225", "28.57235", "34.5373", "34.5374"]),
    ]);
    expect(island).toMatchObject({ name: "Bonaire", position: [-68.247, 12.168] });
    expect(island?.zoom).toBeGreaterThan(9);
    expect(island?.zoom).toBeLessThan(10);
    expect(spot?.zoom).toBe(CLOSEST);
    expect([island?.isSpot, spot?.isSpot]).toEqual([false, true]);
  });

  it("doesn't take a small island for a spot, though the map shows it as closely", () => {
    const [islet] = readFound([result("Klein", "0", "0", ["-0.004", "0.004", "-0.004", "0.004"])]);
    expect(islet).toMatchObject({ zoom: CLOSEST, isSpot: false });
  });

  it("goes by the height of what crosses the date line", () => {
    const [fiji] = readFound([
      result("Fiji", "-18.12", "179.01", ["-21.94", "-12.26", "-180.0", "180.0"]),
    ]);
    expect(fiji?.zoom).toBeGreaterThan(4);
    expect(fiji?.zoom).toBeLessThan(5);
  });

  it("names each place once, the first one", () => {
    const found = readFound([
      result("Bonaire", "12.1", "-68.2"),
      result("Bonaire", "12.2", "-68.3"),
    ]);
    expect(found.map(({ position }) => position)).toEqual([[-68.2, 12.1]]);
  });

  it("leaves out what has no name or no position", () => {
    expect(
      readFound([
        result("", "1", "1"),
        result("Nowhere", "", ""),
        result("Far", "95", "0"),
        result("Word", "x", "0"),
        null,
        7,
      ]),
    ).toEqual([]);
    expect(readFound({ error: "Unable to geocode" })).toEqual([]);
  });

  it("does with a position alone", () => {
    expect(readFound([result("Reef", "1", "2", ["a"])])).toEqual([
      { name: "Reef", position: [2, 1], zoom: 9.5, isSpot: false },
    ]);
  });
});
