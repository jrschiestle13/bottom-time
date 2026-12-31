import { describe, expect, it } from "vitest";
import type { Dive, DiveFields } from "./dive";
import { finderIn, likelyShift, photosDuring, shift } from "./photo-times";
import { type Source, toDive } from "./source";

const dive = (id: string, fields: DiveFields) => toDive({ id, version: 1, fields, sources: [] });
const date = "2026-05-01";
const morning = dive("morning", { date, entryTime: "09:00", durationSeconds: 3000 });
const noon = dive("noon", { date, entryTime: "11:00", durationSeconds: 3000 });
const night = dive("night", { date, entryTime: "23:40", durationSeconds: 2400 });
const dives = [morning, noon, night];
const diveAt = (takenAt: string, among: Dive[]) => finderIn(among)(takenAt)?.dive;
const at = (time: string, day = date) => diveAt(`${day}T${time}`, dives)?.id;

describe("the dive of a photo", () => {
  it("is the one during which it was taken, or shortly before or after", () => {
    expect(at("09:30:00")).toBe("morning");
    expect(at("08:46:00")).toBe("morning");
    expect(at("10:04:00")).toBe("morning");
    expect(at("10:50:00")).toBe("noon");
    expect(at("10:20:00")).toBeUndefined();
    expect(at("00:10:00", "2026-05-02")).toBe("night");
  });

  it("is the nearer one of two", () => {
    const next = dive("next", { date, entryTime: "10:00", durationSeconds: 3000 });
    const found = (time: string) => diveAt(`${date}T${time}`, [morning, next])?.id;
    expect(found("09:54:00")).toBe("morning");
    expect(found("09:56:00")).toBe("next");
  });

  it("can be one without a time, if it is the only one that day", () => {
    const only = dive("only", { date: "2026-06-01" });
    const taken = "2026-06-01T15:00:00";
    expect(diveAt(taken, [...dives, only])?.id).toBe("only");
    expect(diveAt(taken, [only, dive("other", { date: "2026-06-01" })])).toBeUndefined();
    expect(diveAt(taken, [dive("month", { date: "2026-06" })])).toBeUndefined();
  });
});

describe("a camera's clock that is off", () => {
  const taken = ["09:10:00", "09:40:00", "11:20:00", "10:20:00"].map((time) => `${date}T${time}`);

  it("is noticed when another one fits clearly better", () => {
    expect(likelyShift(taken, dives)).toBeUndefined();
    for (const hours of [-6, 5.5, 13]) {
      expect(
        likelyShift(
          taken.map((time) => shift(time, -hours)),
          dives,
        ),
      ).toBe(hours);
    }
  });

  it("isn't suggested when they already fit a dive without a time", () => {
    const evening = dive("evening", { date: "2026-04-30" });
    const times = ["21:10:00", "21:20:00", "21:30:00"].map((time) => `2026-04-30T${time}`);
    expect(likelyShift(times, [morning])).toBe(12);
    expect(likelyShift(times, [morning, evening])).toBeUndefined();
    expect(likelyShift(times, [dive("after", { date })])).toBeUndefined();
    // They say nothing against a correction for the others either.
    const early = taken.map((time) => shift(time, -6));
    expect(likelyShift([...early, ...times], [...dives, evening])).toBe(6);
    const many = Array.from({ length: 9 }, (_, index) => `2026-04-30T21:0${index}:00`);
    expect(likelyShift([...early, ...many], [...dives, evening])).toBeUndefined();
  });

  it("isn't guessed from a single photo", () => {
    expect(likelyShift([`${date}T03:10:00`], dives)).toBeUndefined();
    expect(likelyShift([], dives)).toBeUndefined();
  });

  it("can move a photo to another day", () => {
    expect(shift("2026-12-31T23:10:05", 2)).toBe("2027-01-01T01:10:05");
  });
});

describe("the photos taken during a dive", () => {
  const source: Source = {
    id: "import",
    kind: "suunto",
    key: "SYNTHETIC-0001@2026-05-01T13:00:40.500Z",
    fields: { date, entryTime: "09:00", utcOffsetMinutes: -240, durationSeconds: 1200 },
  };
  const depth = { seconds: [0, 60, 600, 1000, 1200], values: [0, 12, 21, 10, 0] };
  const from = (fields: DiveFields) =>
    toDive({ id: "watch", version: 1, fields, sources: [source] });
  const photo = (time?: string) => ({
    id: time?.replaceAll(":", "") ?? "no-time",
    dive: "watch",
    width: 4,
    height: 3,
    ...(time && { takenAt: `${date}T${time}` }),
  });
  const during = (times: (string | undefined)[], fields: DiveFields = {}, readings = depth) =>
    photosDuring(from(fields), source, times.map(photo), readings).map(
      ({ photo: { id }, second, depthMeters }) => [id, second, depthMeters],
    );

  it("are placed to the second, with the depth then", () => {
    expect(during(["09:01:10", "09:01:40", undefined])).toEqual([
      ["090110", 29.5, 5.9],
      ["090140", 59.5, 11.9],
    ]);
  });

  it("aren't those from before or after it, or from a gap in the readings", () => {
    expect(during(["09:00:30", "09:05:00", "09:20:41"])).toEqual([]);
  });

  it("follow a correction of the zone, and not of the minutes", () => {
    expect(during(["15:01:10"], { date, entryTime: "15:00" })).toEqual([["150110", 29.5, 5.9]]);
    expect(during(["09:01:10"], { date, entryTime: "08:50" })).toEqual([["090110", 29.5, 5.9]]);
    expect(during(["09:01:10"], { date, entryTime: "15:00" })).toEqual([]);
    expect(during(["15:01:10"], { date, entryTime: "15:03" })).toEqual([["150110", 29.5, 5.9]]);
    for (const entryTime of ["08:36", "08:40", "08:45", "09:15", "09:20", "09:24"])
      expect(during(["09:01:10"], { date, entryTime })).toEqual([["090110", 29.5, 5.9]]);
  });

  it("go by the length of the dive until there are readings", () => {
    const photos = ["09:00:30", "09:05:40", "09:20:41"].map(photo);
    expect(photosDuring(from({}), source, photos, undefined)).toEqual([
      { photo: photos[1], second: 299.5 },
    ]);
  });
});
