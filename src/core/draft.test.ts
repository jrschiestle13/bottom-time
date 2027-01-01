import { describe, expect, it } from "vitest";
import { logbook } from "../../fixtures/logbook";
import type { Dive, DiveFields } from "./dive";
import {
  type Draft,
  fillIn,
  fromDraft,
  keepsPosition,
  pickSite,
  sameTrip,
  setNumber,
  setText,
  switchUnits,
  toDraft,
  undoPick,
} from "./draft";
import type { SiteFields } from "./places";

const empty = () => toDraft({}, "metric");
const fieldsOf = (result: ReturnType<typeof fromDraft>) => {
  if ("errors" in result) throw new Error(JSON.stringify(result.errors));
  return result.fields;
};
const errorsOf = (result: ReturnType<typeof fromDraft>) =>
  "errors" in result ? result.errors : {};

const FULL: DiveFields = {
  date: "2026-03-05",
  entryTime: "10:05",
  utcOffsetMinutes: -240,
  diveNumber: 14,
  siteName: "Salt Pier",
  place: "Bonaire",
  country: "Caribbean Netherlands",
  latitude: 12.083411,
  longitude: -68.281666,
  durationSeconds: 2657,
  maxDepthMeters: 28.43,
  avgDepthMeters: 14.07,
  minWaterTempCelsius: 26.4,
  maxWaterTempCelsius: 27.6,
  airTempCelsius: 30,
  visibilityMeters: 25,
  current: "light",
  waterType: "salt",
  entryType: "shore",
  purpose: "training",
  course: "Rescue Diver",
  tanks: [
    { volumeLiters: 11.1, material: "aluminium", oxygenPercent: 32, startBar: 207.8, endBar: 62 },
    { oxygenPercent: 50 },
  ],
  weightKilograms: 5.5,
  suit: "3 mm",
  buddies: ["Someone"],
  guide: "Someone else",
  diveCenter: "Made Up Divers",
  wildlife: [{ name: "Seahorse", species: { taxonId: 49106, latin: "Hippocampus" } }],
  albumLink: "https://photos.example/album",
  rating: 5,
  notes: "Two\n\nparagraphs.",
};

describe("the dive form", () => {
  it("saves nothing when nothing is filled in", () => {
    expect(fieldsOf(fromDraft(empty()))).toEqual({});
  });

  it.each(["metric", "imperial"] as const)(
    "opens and saves without changing anything, in %s",
    (units) => {
      for (const dive of [FULL, ...logbook.map((made) => made.dive)]) {
        expect(fieldsOf(fromDraft(toDraft(dive, units), dive))).toEqual(dive);
      }
    },
  );

  it("keeps zero, and removes a field that was cleared", () => {
    const draft = setNumber(empty(), "minWaterTempCelsius", "0", "metric");
    expect(fieldsOf(fromDraft(draft))).toEqual({ minWaterTempCelsius: 0 });
    const cleared = setNumber(
      toDraft({ maxDepthMeters: 18 }, "metric"),
      "maxDepthMeters",
      " ",
      "metric",
    );
    expect(fieldsOf(fromDraft(cleared, { maxDepthMeters: 18 }))).toEqual({});
  });

  it("keeps an animal's species when only its capitals change, and not for another animal", () => {
    const [seahorse] = FULL.wildlife ?? [];
    const draft = setText(toDraft(FULL, "metric"), "wildlife", "seahorse\nSeahare");
    expect(fieldsOf(fromDraft(draft, FULL)).wildlife).toEqual([
      { ...seahorse, name: "seahorse" },
      { name: "Seahare" },
    ]);
  });

  it("stores imperial entries as metric", () => {
    let draft = setNumber(empty(), "maxDepthMeters", "60", "imperial");
    draft = setNumber(draft, "minWaterTempCelsius", "81", "imperial");
    draft = setNumber(draft, "startBar", "3000", "imperial");
    const fields = fieldsOf(fromDraft(draft));
    expect(fields.maxDepthMeters).toBe(18.288);
    expect(fields.minWaterTempCelsius).toBeCloseTo(27.22, 2);
    expect(fields.tanks?.[0]?.startBar).toBeCloseTo(206.8, 1);
  });

  it("switches units without losing precision", () => {
    let draft = setNumber(empty(), "maxDepthMeters", "60", "imperial");
    draft = setNumber(draft, "durationSeconds", "about 40", "imperial");
    draft = switchUnits(draft, "metric");
    expect(draft.numbers.maxDepthMeters.text).toBe("18.29");
    expect(draft.numbers.durationSeconds.text).toBe("about 40");
    expect(switchUnits(draft, "imperial").numbers.maxDepthMeters.text).toBe("60");
  });

  it("takes minutes, and a decimal comma", () => {
    let draft = setNumber(empty(), "durationSeconds", "51", "metric");
    draft = setNumber(draft, "maxDepthMeters", "18,3", "metric");
    expect(fieldsOf(fromDraft(draft))).toEqual({ durationSeconds: 3060, maxDepthMeters: 18.3 });
  });

  it("asks when a comma could mean thousands", () => {
    const draft = setNumber(empty(), "startBar", "3,000", "imperial");
    expect(errorsOf(fromDraft(draft)).startBar).toContain("comma");
    const plain = setNumber(empty(), "startBar", "3000", "imperial");
    expect(fieldsOf(fromDraft(plain)).tanks?.[0]?.startBar).toBeGreaterThan(200);
  });

  it("shows decimals as they were typed when a dive is opened again", () => {
    const { numbers } = toDraft({ minWaterTempCelsius: 26.4, durationSeconds: 2670 }, "metric");
    expect(numbers.minWaterTempCelsius.text).toBe("26.4");
    expect(numbers.durationSeconds.text).toBe("44.5");
  });

  it.each([
    ["2014", "", "", "2014"],
    ["2014", "06", "", "2014-06"],
    ["2014", "06", "3", "2014-06-03"],
  ])("takes a date as precise as is known: %s %s %s", (year, month, day, date) => {
    let draft = setText(empty(), "year", year);
    draft = setText(setText(draft, "month", month), "day", day);
    expect(fieldsOf(fromDraft(draft))).toEqual({ date });
  });

  it("says what is wrong, on the field where it is", () => {
    const date = (year: string, month: string, day: string) =>
      errorsOf(
        fromDraft(setText(setText(setText(empty(), "year", year), "month", month), "day", day)),
      );
    expect(date("14", "", "")).toHaveProperty("year");
    expect(date("", "06", "")).toHaveProperty("year");
    expect(date("2014", "", "3")).toHaveProperty("month");
    expect(date("2014", "02", "30")).toHaveProperty("day");
    const number = (key: "maxDepthMeters" | "startBar" | "diveNumber", text: string) =>
      errorsOf(fromDraft(setNumber(empty(), key, text, "metric")));
    expect(number("maxDepthMeters", "deep")).toHaveProperty("maxDepthMeters");
    expect(number("maxDepthMeters", "-3").maxDepthMeters).toContain("below zero");
    expect(number("startBar", "3000").startBar).toContain("unit");
    expect(number("diveNumber", "0").diveNumber).toContain("above zero");
    expect(number("diveNumber", "1.5").diveNumber).toContain("whole");
  });

  it("reports every mistake at once", () => {
    let draft = setNumber(empty(), "maxDepthMeters", "abc", "metric");
    draft = setNumber(draft, "durationSeconds", "-5", "metric");
    draft = setText(draft, "day", "40");
    expect(Object.keys(errorsOf(fromDraft(draft))).sort()).toEqual([
      "day",
      "durationSeconds",
      "maxDepthMeters",
      "month",
      "year",
    ]);
  });

  it("fills in the same trip without touching what was typed", () => {
    let draft = setText(empty(), "place", "Saba");
    draft = setText(draft, "year", "2027");
    expect(fieldsOf(fromDraft(fillIn(draft, sameTrip(FULL), "metric")))).toEqual({
      ...sameTrip(FULL),
      place: "Saba",
      date: "2027",
    });
  });

  const belize = { siteName: "Blue Hole", country: "Belize", latitude: 17.3, longitude: -87.5 };
  const palau = { siteName: "Blue Corner", place: "Koror", latitude: 7.1, longitude: 134.2 };
  const saved = (draft: Draft) => fieldsOf(fromDraft(draft));

  it("fills in a site without mixing it with another", () => {
    const other = toDraft(belize, "metric");
    expect(saved(pickSite(other, palau, "metric", false))).toEqual(palau);
    const { latitude, longitude } = belize;
    expect(saved(pickSite(other, palau, "metric", true))).toEqual({
      ...palau,
      latitude,
      longitude,
    });
    // Nothing is known about where this one is.
    expect(saved(pickSite(other, { siteName: "Pier" }, "metric", false))).toEqual({
      siteName: "Pier",
      country: "Belize",
    });
  });

  it("only gives up a position that belongs to the site the dive leaves", () => {
    const saved = (fields: DiveFields, imported?: DiveFields): Dive => {
      const sources = imported
        ? [{ id: "s", key: "s", kind: "suunto" as const, fields: imported }]
        : [];
      return { ...fields, id: "a", version: 1, stored: { id: "a", version: 1, fields, sources } };
    };
    const keeps = (
      dive: Dive | undefined,
      site: SiteFields,
      draft = toDraft(dive ?? {}, "metric"),
    ) => keepsPosition(draft, site, dive);
    const { latitude, longitude } = belize;
    const spot = { latitude, longitude };
    expect(keeps(saved(belize), palau)).toBe(false);
    expect(keeps(saved({ siteName: "Blue Hole" }), belize)).toBe(false);
    // The same site, or none before.
    expect(keeps(saved(belize), { siteName: "blue hole", place: "Lighthouse Reef" })).toBe(true);
    expect(keeps(saved({ date: "2022", ...spot }), palau)).toBe(true);
    expect(keeps(saved({ ...belize, country: "Malta" }), belize)).toBe(false);
    // Measured, also if it was corrected since.
    expect(keeps(saved(belize, spot), palau)).toBe(true);
    expect(keeps(saved(belize, { latitude: 17, longitude: -87 }), palau)).toBe(true);
    // Typed just now.
    const typed = setNumber(toDraft(belize, "metric"), "latitude", "17.4", "metric");
    expect(keeps(saved(belize), palau, typed)).toBe(true);
    expect(keeps(undefined, palau, typed)).toBe(true);
  });

  it("saves a course only with training", () => {
    const training = { purpose: "training", course: "Rescue Diver" } as const;
    const draft = toDraft(training, "metric");
    expect(fieldsOf(fromDraft(setText(draft, "purpose", "fun"), training))).toEqual({
      purpose: "fun",
    });
  });

  it("puts back what was there before a site was picked", () => {
    const before = toDraft(
      { siteName: "Blue", place: "Bonaire", latitude: 12, longitude: -68 },
      "metric",
    );
    const after = pickSite(before, palau, "metric", false);
    const renamed = setText(after, "siteName", "Blue Cave");
    expect(saved(undoPick(renamed, { before, after }))).toEqual({
      siteName: "Blue Cave",
      place: "Bonaire",
      latitude: 12,
      longitude: -68,
    });
    const corrected = setText(setNumber(after, "latitude", "7.2", "metric"), "country", "Palau");
    expect(saved(undoPick(corrected, { before, after }))).toEqual({
      ...palau,
      country: "Palau",
      latitude: 7.2,
    });
  });

  it("takes the link to an album as it is typed, and only to a web page", () => {
    const typed = (link: string) => fromDraft(setText(empty(), "albumLink", link));
    expect(fieldsOf(typed(" photos.example/album "))).toEqual({
      albumLink: "https://photos.example/album",
    });
    expect(fieldsOf(typed(" "))).toEqual({});
    for (const link of ["photos.example:8080/a?t=1:2", "http://nas:2283/share/a"]) {
      expect(fieldsOf(typed(link)).albumLink).toMatch(/^https?:\/\/[pn]/);
    }
    const problem = { albumLink: expect.stringContaining("Use the whole link") };
    for (const link of [
      "javascript:alert(1)",
      "my album",
      "album",
      "/album",
      "https://a.example/my album",
      `https://a.example/${"x".repeat(2000)}`,
    ]) {
      expect(errorsOf(typed(link))).toEqual(problem);
    }
  });

  it("carries over what stays the same on a trip, and nothing about the dive itself", () => {
    expect(sameTrip(FULL)).toEqual({
      date: FULL.date,
      place: FULL.place,
      country: FULL.country,
      waterType: FULL.waterType,
      weightKilograms: FULL.weightKilograms,
      suit: FULL.suit,
      buddies: FULL.buddies,
      guide: FULL.guide,
      diveCenter: FULL.diveCenter,
      albumLink: FULL.albumLink,
    });
    expect(sameTrip({})).toEqual({});
  });
});
