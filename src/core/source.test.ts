import { describe, expect, it } from "vitest";
import {
  importedFields,
  type Source,
  type StoredDive,
  seriesSchema,
  shownFields,
  typedFrom,
} from "./source";

const watch: Source = {
  id: "1",
  kind: "suunto",
  key: "w",
  fields: {
    date: "2026-03-12",
    entryTime: "10:05",
    utcOffsetMinutes: -240,
    maxDepthMeters: 30.1,
    minWaterTempCelsius: 26.9,
    tanks: [{ startBar: 207.82, endBar: 74 }],
    notes: "from the watch",
  },
};
const ssi: Source = {
  id: "2",
  kind: "ssi",
  key: "s",
  fields: {
    date: "2026-03-12",
    entryTime: "10:00",
    siteName: "Salt Pier",
    maxDepthMeters: 30,
    avgDepthMeters: 16,
    tanks: [{ volumeLiters: 11.1, startBar: 210 }],
    notes: "from SSI",
  },
};

const bare: StoredDive = { id: "d", version: 1, fields: {}, sources: [] };

describe("a dive and its imports", () => {
  it.each([[[watch, ssi]], [[ssi, watch]]])(
    "takes measurements from the watch and the rest from SSI",
    (sources) => {
      expect(importedFields(sources)).toEqual({
        date: "2026-03-12",
        entryTime: "10:05",
        utcOffsetMinutes: -240,
        siteName: "Salt Pier",
        maxDepthMeters: 30.1,
        avgDepthMeters: 16,
        minWaterTempCelsius: 26.9,
        tanks: [{ volumeLiters: 11.1, startBar: 207.82, endBar: 74 }],
        notes: "from SSI",
      });
    },
  );

  it("never mixes the time of one with the time zone of another", () => {
    const dateOnly: Source = { ...watch, fields: { date: "2026-03-11" } };
    const { date, entryTime } = importedFields([dateOnly, ssi]);
    expect({ date, entryTime }).toEqual({ date: "2026-03-11", entryTime: undefined });
  });

  it("puts what was typed first, and keeps emptied fields empty", () => {
    const typed = { maxDepthMeters: 29, rating: 4, cleared: ["notes" as const] };
    const shown = shownFields(typed, [watch, ssi]);
    expect(shown).toMatchObject({ maxDepthMeters: 29, rating: 4, siteName: "Salt Pier" });
    expect(shown.notes).toBeUndefined();
  });

  it("keeps only what an edit changed", () => {
    const sources = [watch, ssi];
    const stored = { ...bare, sources };
    const shown = importedFields(sources);
    expect(typedFrom(shown, stored)).toEqual({});

    const { notes: _, ...rest } = shown;
    const edited = { ...rest, maxDepthMeters: 0, rating: 5 };
    const typed = typedFrom(edited, stored);
    expect(typed).toEqual({ maxDepthMeters: 0, rating: 5, cleared: ["notes"] });
    expect(shownFields(typed, sources)).toEqual(edited);
  });

  it("keeps everything typed when there are no imports", () => {
    expect(typedFrom(ssi.fields, bare)).toEqual(ssi.fields);
    expect(typedFrom({}, bare)).toEqual({});
  });
});

describe("seriesSchema", () => {
  it("drops a safety stop that ends before it begins, and keeps the rest", () => {
    const depthMeters = { seconds: [0, 10], values: [1, 2] };
    const read = seriesSchema.parse({ depthMeters, safetyStops: [{ from: 100, to: 5 }] });
    expect(read).toEqual({ depthMeters, safetyStops: undefined });
  });

  it("still shows the depth when only the route is impossible", () => {
    const depthMeters = { seconds: [0, 1], values: [0, 1] };
    const route = { seconds: [0], east: [30_000], north: [0] };
    const read = seriesSchema.parse({ depthMeters, route });
    expect(read.depthMeters).toEqual(depthMeters);
    expect(read.route).toBeUndefined();
  });

  const accepts = (depthMeters: object) => seriesSchema.safeParse({ depthMeters }).success;

  it("takes readings, and refuses what couldn't be drawn", () => {
    expect(accepts({ seconds: [0, 10, 10], values: [0, 4.5, 5] })).toBe(true);
    expect(accepts({ seconds: [0, 10], values: [0, 1e10] })).toBe(false);
    expect(accepts({ seconds: [0, 10] })).toBe(false);
    expect(accepts({ seconds: [0, 10], values: [0] })).toBe(false);
    expect(accepts({ seconds: [10, 0], values: [0, 1] })).toBe(false);
    expect(accepts({ seconds: [0, 10], values: [0, null] })).toBe(false);
    const many = Array.from({ length: 200_001 }, () => 0);
    expect(accepts({ seconds: many, values: many })).toBe(false);
    expect(seriesSchema.safeParse({ tankBar: many }).success).toBe(false);
  });

  it("stops at the first wrong one, however many there are", () => {
    const wrong = { seconds: [0], values: Array.from({ length: 200_000 }, () => []) };
    expect(seriesSchema.safeParse({ depthMeters: wrong }).error?.issues).toHaveLength(1);
  });
});
