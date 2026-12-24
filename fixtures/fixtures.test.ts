import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { diveFieldsSchema } from "../src/core/dive";
import { buildFiles } from "./build";
import { logbook } from "./logbook";

const files = buildFiles(logbook);

interface Sample {
  TimeISO8601: string;
  Depth?: number;
  Cylinders?: { Pressure: number | null }[];
}

describe("fixtures", () => {
  it.each([...files.keys()])("%s is what the generator writes", (path) => {
    expect(readFileSync(`fixtures/${path}`, "utf8")).toBe(files.get(path));
  });

  it("has about 30 dives, all valid, including one with nothing in it", () => {
    expect(logbook.length).toBeGreaterThanOrEqual(28);
    for (const { dive } of logbook) expect(diveFieldsSchema.parse(dive)).toEqual(dive);
    expect(logbook.some(({ dive }) => Object.keys(dive).length === 0)).toBe(true);
  });

  it("only ever carries a made-up serial number", () => {
    const serials = [...files.values()].flatMap(
      (text) => text.match(/"SerialNumber":"[^"]*"/g) ?? [],
    );
    expect(new Set(serials)).toEqual(new Set(['"SerialNumber":"SYNTHETIC-0001"']));
  });

  it("has the traps the importer has to survive", () => {
    const { Header, Samples } = JSON.parse(files.get("suunto/bonaire-1-tank-and-route.json") ?? "")
      .DeviceLog as { Header: { Temperature: { Min: number; Max: number } }; Samples: Sample[] };
    expect(Header.Temperature.Min).toBeGreaterThan(Header.Temperature.Max);
    const times = Samples.map((sample) => Date.parse(sample.TimeISO8601));
    expect(times).not.toEqual(times.toSorted((a, b) => a - b));
    const pressures = Samples.flatMap((sample) => sample.Cylinders?.[0]?.Pressure ?? []);
    expect(pressures.at(-1)).toBeLessThan(100_000);
  });
});
