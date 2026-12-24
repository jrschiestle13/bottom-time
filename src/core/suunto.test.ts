import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import expected from "../../fixtures/suunto-expected.json";
import { readSuunto } from "./suunto";

const text = (file: string) => readFileSync(`fixtures/suunto/${file}`, "utf8");

function read(content: string) {
  const result = readSuunto(content);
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

  it("puts the readings in order", () => {
    const { seconds } = read(text("bonaire-1-tank-and-route.json")).series.temperatureCelsius ?? {};
    expect(seconds).toEqual([...(seconds ?? [])].sort((a, b) => a - b));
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
    expect(readSuunto(content)).toEqual({ problem: expect.stringContaining(problem) });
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
