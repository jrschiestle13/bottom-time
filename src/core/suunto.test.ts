import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import expected from "../../fixtures/suunto-expected.json";
import { deepestBetween } from "./profile";
import { readFile } from "./read";

const text = (file: string) => readFileSync(`fixtures/suunto/${file}`, "utf8");

function read(content: string) {
  const result = readFile(content);
  if ("problem" in result) throw new Error(result.problem);
  const [dive] = result.found;
  if (!dive || result.found.length > 1) throw new Error("not one dive");
  expect(dive.original).toBe(content);
  return dive;
}

/** The first made-up dive with something about it changed. */
// biome-ignore lint/suspicious/noExplicitAny: the point is to break the file in any way
function changed(change: (log: any) => void) {
  const file = JSON.parse(text("bonaire-1-tank-and-route.json"));
  change(file.DeviceLog);
  return JSON.stringify(file);
}

describe("reading a Suunto file", () => {
  it.each(expected)("finds what $file was made from", (made) => {
    const { source, series } = read(text(made.file));
    const { fields } = source;
    expect(made.startedAt.startsWith(`${fields.date}T${fields.entryTime}`)).toBe(true);
    const zone = made.startedAt.slice(-6);
    const minutes = Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4));
    expect(fields.utcOffsetMinutes).toBe(zone.startsWith("-") ? -minutes : minutes);
    expect(source.key).toBe(`SYNTHETIC-0001@${new Date(made.startedAt).toISOString()}`);

    expect(fields).toMatchObject({
      durationSeconds: made.durationSeconds,
      maxDepthMeters: made.maxDepthMeters,
      avgDepthMeters: made.avgDepthMeters,
      minWaterTempCelsius: made.minWaterTempCelsius,
      maxWaterTempCelsius: made.maxWaterTempCelsius,
    });
    expect(fields.tanks).toEqual("tank" in made ? [made.tank] : undefined);
    expect(series.tankBar?.length).toBe("tank" in made ? 1 : undefined);
    expect([fields.latitude, fields.longitude]).toEqual([
      made.entry?.latitude,
      made.entry?.longitude,
    ]);
    expect(series.route?.seconds.length).toBe(made.route?.points);
    if (made.route) {
      expect(Math.max(...(series.route?.east ?? []))).toBe(made.route.eastMost);
      expect(Math.max(...(series.route?.north ?? []))).toBe(made.route.northMost);
    }
    expect(Math.max(...(series.depthMeters?.values ?? []))).toBe(made.maxDepthMeters);
    expect(fields.notes).toBeUndefined();
  });

  it("finds the safety stop, the no-deco time and the length of the route", () => {
    const { series } = read(text("bonaire-1-tank-and-route.json"));
    const [stop, ...others] = series.safetyStops ?? [];
    if (!stop || !series.depthMeters) throw new Error("no stop");
    expect(others).toEqual([]);
    expect(stop.to - stop.from).toBeGreaterThan(150);
    expect(stop.to - stop.from).toBeLessThan(210);
    expect(deepestBetween(series.depthMeters, stop.from, stop.to)).toBeLessThan(7);
    const noDeco = series.noDecoSeconds?.values ?? [];
    expect(Math.max(...noDeco)).toBe(6000);
    // The 0 at the surface isn't one.
    expect(Math.min(...noDeco)).toBeGreaterThanOrEqual(300);
    expect(series.routeMeters).toBeGreaterThan(100);
  });

  it("doesn't guess when a stop ended that was cut short", () => {
    const { series } = read(
      changed((log) => {
        log.Samples = log.Samples.filter(
          // biome-ignore lint/suspicious/noExplicitAny: as above
          ({ DiveEvents }: any) => DiveEvents?.Notify?.Type !== "Stop done",
        );
      }),
    );
    expect(series.safetyStops).toBeUndefined();
  });

  it("takes a stop for done only when the watch says so, and not when it stops saying so", () => {
    const { series } = read(
      changed(({ Samples }) => {
        const at = Samples.findLast(
          // biome-ignore lint/suspicious/noExplicitAny: as above
          ({ DiveEvents }: any) => DiveEvents?.State?.Type === "At Safety Stop",
        );
        Samples.push({
          TimeISO8601: at.TimeISO8601,
          DiveEvents: { Notify: { Active: false, Type: "Stop done" } },
        });
      }),
    );
    expect(series.safetyStops).toEqual(
      read(text("bonaire-1-tank-and-route.json")).series.safetyStops,
    );
  });

  it.each([
    ["went deep again", { Depth: 14 }],
    [
      "was told of the next",
      { DiveEvents: { State: { Active: true, Type: "Safety Stop Ahead" } } },
    ],
  ])("doesn't join a stop that was left to the next one, when the diver %s", (_, after) => {
    const whole = read(text("bonaire-1-tank-and-route.json")).series.safetyStops;
    const { series } = read(
      changed(({ Samples }) => {
        const { TimeISO8601 } = Samples[Math.floor(Samples.length / 4)];
        for (const sample of Samples) {
          if (sample.Depth > 9) sample.Depth = 9;
          if (sample.DiveEvents?.State?.Type === "Safety Stop Ahead") sample.DiveEvents = {};
        }
        Samples.push(
          { TimeISO8601, DiveEvents: { State: { Active: true, Type: "At Safety Stop" } } },
          { TimeISO8601, ...after },
        );
      }),
    );
    expect(series.safetyStops).toEqual(whole);
  });

  it("has no length for a route that isn't there", () => {
    const { series } = read(text("silfra-no-tank-no-route.json"));
    expect(series.route).toBeUndefined();
    expect(series.routeMeters).toBeUndefined();
  });

  it("reads the same dive from readings in any order", () => {
    const { source, series } = read(text("bonaire-1-tank-and-route.json"));
    const reversed = read(changed(({ Samples }) => Samples.reverse()));
    expect(reversed.source.fields).toEqual(source.fields);
    expect(reversed.series).toEqual(series);
  });

  it("keeps the end of a dive that was recorded from before it started", () => {
    const { source } = read(text("bonaire-1-tank-and-route.json"));
    const early = read(
      changed(({ Header }) => {
        Header.DateTime = Header.DateTime.replace("T10:05", "T10:04");
      }),
    );
    expect(early.series.depthMeters?.values.at(-1)).toBeLessThan(2);
    expect(early.source.fields.tanks?.[0]?.endBar).toBeCloseTo(
      source.fields.tanks?.[0]?.endBar ?? 0,
      0,
    );
  });

  it("drops an impossible pressure without losing the tank", () => {
    const { source } = read(
      changed(({ Samples }) => {
        const first = Samples.find((sample: { Cylinders?: unknown }) => sample.Cylinders);
        if (first?.Cylinders) first.Cylinders[0].Pressure = 90_000_000;
      }),
    );
    expect(source.fields.tanks).toEqual([{ startBar: expect.closeTo(207.8, 0), endBar: 74 }]);
  });

  it.each([
    ["nothing", "", "damaged"],
    ["a cut-off file", text("bonaire-1-tank-and-route.json").slice(0, 5000), "damaged"],
    ["other JSON", '{"DeviceLog":[]}', "isn't a dive from"],
    ["null", "null", "isn't a dive from"],
    ["a run", text("not-a-dive.json"), "not a scuba dive"],
    [
      "a dive without a time",
      changed(({ Header }) => {
        delete Header.DateTime;
      }),
      "when",
    ],
  ])("explains %s", (_, content, problem) => {
    expect(readFile(content)).toEqual({ problem: expect.stringContaining(problem) });
  });

  it("reads a dive with almost nothing in it, and guesses nothing", () => {
    const { source, series } = read('{"DeviceLog":{"Header":{"DateTime":"2026-03-12T10:05"}}}');
    expect(source.fields).toEqual({ date: "2026-03-12", entryTime: "10:05" });
    expect(series).toEqual({});
  });

  it("leaves out an impossible value and keeps the rest", () => {
    const { source } = read(
      changed(({ Header, Samples }) => {
        Header.DepthAverage = -4;
        Samples.push(null, 7, { TimeISO8601: "nonsense", Depth: 9000 });
      }),
    );
    expect(source.fields.avgDepthMeters).toBeUndefined();
    expect(source.fields.maxDepthMeters).toBe(30.1);
  });

  it("drops an absurd depth without losing the profile", () => {
    const { series } = read(
      changed(({ Samples }) => {
        const [first] = Samples as { TimeISO8601: string }[];
        Samples.push({ TimeISO8601: first?.TimeISO8601, Depth: 655.35 });
      }),
    );
    expect(series.depthMeters?.values.length).toBeGreaterThan(100);
    expect(series.depthMeters?.values).not.toContain(655.35);
  });

  it("falls back on the readings when the summary is missing", () => {
    const { source } = read(
      changed(({ Header }) => {
        for (const key of ["Depth", "Temperature", "DiveTime"]) delete Header[key];
      }),
    );
    expect(source.fields).toMatchObject({
      maxDepthMeters: 30.1,
      minWaterTempCelsius: 26.9,
      maxWaterTempCelsius: 27.6,
    });
    expect(source.fields.durationSeconds).toBeUndefined();
    // Not the pressure left after the regulator was purged on the surface.
    expect(source.fields.tanks?.[0]?.endBar).toBeGreaterThan(70);
  });

  it("leaves out an impossible temperature and keeps the others", () => {
    const { source, series } = read(
      changed(({ Samples }) => {
        const some = Samples.filter((sample: object) => "Temperature" in sample);
        some[50].Temperature = 0;
        some[60].Temperature = 500;
      }),
    );
    expect(source.fields).toMatchObject({ minWaterTempCelsius: 26.9, maxWaterTempCelsius: 27.6 });
    expect(series.temperatureCelsius?.values).not.toContain(-273.15);
  });

  it("rounds the position to about a metre", () => {
    const { source } = read(
      changed(({ Samples }) => {
        Samples[0].DiveRouteOrigin.Latitude = 12.345678901234567;
      }),
    );
    expect(source.fields.latitude).toBe(12.34568);
  });

  describe("when no satellites were found before the dive", () => {
    const made = expected.find(({ file }) => file === "bonaire-1-tank-and-route.json");
    // biome-ignore lint/suspicious/noExplicitAny: as above
    const withoutStart = (change: (samples: any[]) => void = () => {}) =>
      read(
        changed(({ Samples }) => {
          const { DiveRouteOrigin } = Samples.find((sample: object) => "DiveRouteOrigin" in sample);
          Object.assign(DiveRouteOrigin, { Latitude: 0, Longitude: 0 });
          change(Samples);
        }),
      ).source.fields;

    it("works out the start from where the diver surfaced", () => {
      const { latitude = 0, longitude = 0 } = withoutStart();
      // The made-up fix is 13 m to the north and 8 m to the west of the end of the route: 0.0001 degrees is 11 m.
      expect(Math.abs(latitude - (made?.entry?.latitude ?? 0))).toBeLessThan(0.00015);
      expect(Math.abs(longitude - (made?.entry?.longitude ?? 0))).toBeLessThan(0.0001);
    });

    it("takes off all of the way there, north and east", () => {
      const near = withoutStart();
      const far = withoutStart((samples) => {
        for (const { DiveRoute } of samples) {
          if (DiveRoute) Object.assign(DiveRoute, { X: DiveRoute.X + 500, Y: DiveRoute.Y + 500 });
        }
      });
      expect((near.latitude ?? 0) - (far.latitude ?? 0)).toBeCloseTo(0.00449, 4);
      expect((near.longitude ?? 0) - (far.longitude ?? 0)).toBeCloseTo(0.00459, 4);
    });

    it("skips a fix that can't be right, and takes none from long after the route", () => {
      // biome-ignore lint/suspicious/noExplicitAny: as above
      const fixes = (samples: any[]) => samples.filter((sample) => "Latitude" in sample);
      const near = withoutStart();
      const { latitude } = withoutStart((samples) => {
        Object.assign(fixes(samples)[0] ?? {}, { Latitude: 9 });
      });
      expect(Math.abs((latitude ?? 0) - (near.latitude ?? 0))).toBeLessThan(0.0001);
      const late = withoutStart((samples) => {
        for (const sample of fixes(samples)) {
          const time = new Date(Date.parse(sample.TimeISO8601) + 3_600_000).toISOString();
          Object.assign(sample, { TimeISO8601: time });
        }
      });
      expect(late).not.toHaveProperty("latitude");
    });

    it.each([
      [1, 179.99999, -179.99998],
      [-1, -179.99999, 179.99998],
    ])("finds a start on the other side of the date line (%i)", (way, fix, start) => {
      const { longitude } = withoutStart((samples) => {
        for (const sample of samples) {
          if (sample.Longitude) sample.Longitude = (fix * Math.PI) / 180;
          if (sample.DiveRoute) sample.DiveRoute.X *= way;
        }
      });
      expect(longitude).toBeCloseTo(start, 5);
    });

    it("says nothing when none were found later either", () => {
      const fields = withoutStart((samples) => {
        for (const sample of samples) if ("Latitude" in sample) sample.Latitude = null;
      });
      expect(fields).not.toHaveProperty("latitude");
      expect(fields).not.toHaveProperty("longitude");
    });
  });

  it("takes the temperatures from the summary when there are no readings", () => {
    const { source } = read(
      changed(({ Samples }) => {
        for (const sample of Samples) delete sample.Temperature;
      }),
    );
    expect(source.fields).toMatchObject({ minWaterTempCelsius: 26.2, maxWaterTempCelsius: 27.6 });
  });

  it("keeps two tanks apart", () => {
    const { source, series } = read(
      changed(({ Samples }) => {
        for (const { Cylinders } of Samples) if (Cylinders) Cylinders[2].Pressure = 15_000_000;
      }),
    );
    expect(source.fields.tanks).toEqual([
      { startBar: 207.82, endBar: 74 },
      { startBar: 150, endBar: 150 },
    ]);
    expect(series.tankBar).toHaveLength(2);
  });
});
