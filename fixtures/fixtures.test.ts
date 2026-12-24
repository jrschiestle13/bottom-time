import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { diveFieldsSchema } from "../src/core/dive";
import { buildFiles } from "./build";
import { logbook } from "./logbook";

const files = buildFiles(logbook);

interface Sample {
  TimeISO8601: string;
  Depth?: number;
  Cylinders?: { Pressure: number | null }[];
  DiveRouteOrigin?: { Latitude: number; Longitude: number };
  DiveRoute?: { X: number; Y: number; Z: number };
  Latitude?: number;
  Longitude?: number;
  EHPE?: number;
  Temperature?: number;
  DiveEvents?: { State?: { Type: string }; Notify?: { Active: boolean; Type: string } };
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

  it("holds no other data files, so a real export can't slip in", () => {
    const found = readdirSync("fixtures", { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile() && !/\.(ts|md)$/.test(entry.name))
      .map((entry) => `${entry.parentPath}/${entry.name}`.replaceAll("\\", "/"));
    expect(found.sort()).toEqual([...files.keys()].map((path) => `fixtures/${path}`).sort());
  });

  it("only ever carries a made-up serial number", () => {
    const serials = [...files.values()].flatMap(
      (text) => text.match(/"SerialNumber":"[^"]*"/g) ?? [],
    );
    expect(new Set(serials)).toEqual(new Set(['"SerialNumber":"SYNTHETIC-0001"']));
  });

  it("refuses to guess a full date for an SSI dive", () => {
    expect(() => buildFiles([{ dive: { date: "2014" }, ssi: {} }])).toThrow("full date");
  });

  it("leaves out what SSI wasn't told, instead of writing 0", () => {
    const { logbook_details } = JSON.parse(files.get("ssi/export.json") ?? "").responses
      .get_divelog;
    expect(logbook_details[0]).toMatchObject({
      odin_user_log_date: "2013-08-17",
      // SSI always writes a time.
      odin_user_log_entry_time: "00:00",
      odin_user_log_divetime: null,
      odin_user_log_depth_m: null,
      odin_user_log_watertemp_c: null,
    });
  });

  describe("has the traps an importer has to survive", () => {
    const read = (name: string) =>
      JSON.parse(files.get(`suunto/${name}.json`) ?? "").DeviceLog as {
        Header: { DiveTime: number; Temperature: { Min: number; Max: number } };
        Samples: Sample[];
      };
    const full = read("bonaire-1-tank-and-route");
    const plain = read("silfra-no-tank-no-route");
    const pressures = ({ Samples }: typeof full) =>
      Samples.flatMap(({ Cylinders }) => (Cylinders ? [Cylinders[0]?.Pressure] : []));

    it("swapped temperatures, in Kelvin", () => {
      expect(full.Header.Temperature.Min).toBeGreaterThan(full.Header.Temperature.Max);
      expect(full.Header.Temperature.Max).toBeGreaterThan(270);
    });

    it("readings out of order, by less than a second", () => {
      const times = full.Samples.map((sample) => Date.parse(sample.TimeISO8601));
      const back = times.map((time, index) => (times[index - 1] ?? time) - time);
      expect(Math.max(...back)).toBeGreaterThan(0);
      expect(Math.max(...back)).toBeLessThan(1000);
    });

    it("a tank that empties after the dive, and one that was never there", () => {
      expect(pressures(full).at(-1)).toBeLessThan(100_000);
      expect(new Set(pressures(plain))).toEqual(new Set([null]));
    });

    it("an origin in degrees, fixes in radians, and 0, 0 for no position", () => {
      const origin = ({ Samples }: typeof full) =>
        Samples.flatMap((sample) => sample.DiveRouteOrigin ?? [])[0];
      expect(origin(full)).toMatchObject({ Latitude: 12.1044, Longitude: -68.2889 });
      expect(origin(plain)).toMatchObject({ Latitude: 0, Longitude: 0 });
      const fix = full.Samples.find((sample) => sample.Latitude !== undefined);
      expect(((fix?.Latitude ?? 0) * 180) / Math.PI).toBeCloseTo(12.1, 1);
      expect(((fix?.Longitude ?? 0) * 180) / Math.PI).toBeCloseTo(-68.3, 1);
    });

    it("a poor first fix, and seconds with fractions", () => {
      const errors = full.Samples.flatMap((sample) => sample.EHPE ?? []);
      expect(errors[0]).toBeGreaterThan(20);
      expect(errors.at(-1)).toBeLessThan(10);
      expect(Number.isInteger(full.Header.DiveTime)).toBe(false);
    });

    it("a watch that cools down after the dive", () => {
      const waters = ({ Samples }: typeof full, from: number, to: number) => {
        const start = Date.parse(Samples[0]?.TimeISO8601 ?? "");
        return Samples.flatMap(({ TimeISO8601, Temperature }) => {
          const second = (Date.parse(TimeISO8601) - start) / 1000;
          return Temperature && second >= from && second < to ? [Temperature] : [];
        });
      };
      const { DiveTime } = full.Header;
      const during = Math.min(...waters(full, 0, DiveTime));
      expect(Math.min(...waters(full, DiveTime, 9999))).toBeLessThan(during - 0.5);
      // Every second in this one, as from a real watch.
      expect(waters(full, 100, 200)).toHaveLength(100);
    });

    it("a thermometer that is slow to follow", () => {
      const coldest = Math.min(
        ...full.Samples.flatMap(({ Temperature }) => Temperature ?? []).slice(0, 1200),
      );
      const when = (is: (sample: Sample) => boolean) =>
        Date.parse(full.Samples.find(is)?.TimeISO8601 ?? "");
      const deepest = Math.max(...full.Samples.map(({ Depth }) => Depth ?? 0));
      const late =
        when(({ Temperature }) => Temperature === coldest) - when(({ Depth }) => Depth === deepest);
      expect(late).toBeGreaterThan(60_000);
    });

    it("satellite fixes some metres from the end of the route", () => {
      const end = full.Samples.findLast(({ DiveRoute }) => DiveRoute)?.DiveRoute;
      const degrees = (value = 0) => (value * 180) / Math.PI;
      const fixes = full.Samples.filter(({ Latitude }) => Latitude !== undefined);
      for (const { Latitude, Longitude } of fixes) {
        const north = (degrees(Latitude) - 12.1044) * 111_320 - (end?.Y ?? 0);
        const east =
          (degrees(Longitude) + 68.2889) * 111_320 * Math.cos((12.1044 * Math.PI) / 180) -
          (end?.X ?? 0);
        expect(Math.hypot(north, east)).toBeGreaterThan(9);
        expect(Math.hypot(north, east)).toBeLessThan(21);
      }
      expect(fixes.length).toBeGreaterThan(2);
    });

    it("a safety stop that is announced, begins and ends", () => {
      const events = full.Samples.flatMap(({ DiveEvents }) => {
        const { State, Notify } = DiveEvents ?? {};
        return State?.Type ?? (Notify?.Active ? Notify.Type : []);
      });
      expect([...new Set(events)]).toEqual(["Safety Stop Ahead", "At Safety Stop", "Stop done"]);
    });

    it("a route in some files and not in others", () => {
      expect(full.Samples.some((sample) => sample.DiveRoute)).toBe(true);
      expect(plain.Samples.some((sample) => sample.DiveRoute)).toBe(false);
    });
  });
});
