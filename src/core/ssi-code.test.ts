import { describe, expect, it } from "vitest";
import type { DiveFields } from "./dive";
import { type Source, toDive } from "./source";
import { ssiCode, ssiVisit } from "./ssi-code";

const DIVE = {
  date: "2026-05-09",
  entryTime: "14:35",
  durationSeconds: 2530,
  maxDepthMeters: 18.32,
  minWaterTempCelsius: 26.42,
  maxWaterTempCelsius: 28,
};

describe("ssiCode", () => {
  it("writes the text that the SSI app is known to read", () => {
    expect(ssiCode(DIVE)).toEqual({
      text: "dive;noid;dive_type:0;divetime:42;datetime:202605091435;depth_m:18.3;user_firstname:;user_lastname:;watertemp_c:26.4;watertemp_max_c:28",
    });
  });

  it("ends with SSI's number for the site, if there is one", () => {
    expect(ssiCode(DIVE, "3314")).toEqual({ text: expect.stringMatching(/;site:3314$/) });
  });

  it("gives nothing but what SSI needs, and never a name", () => {
    const { text } = ssiCode({
      ...DIVE,
      buddies: ["Made-up Buddy"],
      guide: "Made-up Guide",
      notes: "Secret; divetime:1",
      siteName: "Salt Pier",
      latitude: 12.08,
      longitude: -68.28,
    }) as { text: string };
    expect(text).toBe((ssiCode(DIVE) as { text: string }).text);
  });

  it("leaves out temperatures that weren't recorded, and keeps freezing ones", () => {
    const { minWaterTempCelsius: _, maxWaterTempCelsius: __, ...rest } = DIVE;
    expect(ssiCode(rest)).toEqual({ text: expect.stringMatching(/user_lastname:$/) });
    expect(ssiCode({ ...rest, minWaterTempCelsius: 0, maxWaterTempCelsius: 0 })).toEqual({
      text: expect.stringMatching(/;watertemp_c:0;watertemp_max_c:0$/),
    });
  });

  it("says what is missing", () => {
    expect(ssiCode({})).toEqual({
      missing: ["a full date", "a start time", "a dive time above 0", "a depth above 0"],
    });
    expect(ssiCode({ ...DIVE, date: "2026-05" })).toEqual({ missing: ["a full date"] });
    for (const maxDepthMeters of [0, 0.04]) {
      expect(ssiCode({ ...DIVE, maxDepthMeters })).toEqual({ missing: ["a depth above 0"] });
    }
    expect(ssiCode({ ...DIVE, durationSeconds: 0 })).toEqual({ missing: ["a dive time above 0"] });
  });

  it("never turns a very short dive into none", () => {
    expect(ssiCode({ ...DIVE, durationSeconds: 20 })).toEqual({
      text: expect.stringContaining(";divetime:1;"),
    });
  });
});

describe("ssiVisit", () => {
  const PIER = { siteName: "Salt Pier", place: "Bonaire", latitude: 12.08, longitude: -68.28 };
  const dive = (id: string, fields: DiveFields, imported?: DiveFields, kind = "ssi") =>
    toDive({
      id,
      version: 1,
      fields,
      sources: imported ? [{ id: `import-${id}`, kind, key: id, fields: imported } as Source] : [],
    });
  const visit = (one: ReturnType<typeof dive>, ...others: ReturnType<typeof dive>[]) =>
    ssiVisit(one, [one, ...others])?.id;

  it("is the dive's own import, for as long as the site keeps its name", () => {
    expect(visit(dive("a", {}, PIER))).toBe("import-a");
    expect(visit(dive("a", { siteName: "Karpata" }, PIER))).toBeUndefined();
    expect(visit(dive("a", { latitude: -8.27, longitude: 115.59 }, PIER))).toBeUndefined();
    expect(visit(dive("a", {}, {}))).toBeUndefined();
    expect(visit(dive("a", {}, PIER, "suunto"))).toBeUndefined();
  });

  it("is that of another dive at a site of that name nearby", () => {
    const other = dive("b", {}, PIER);
    expect(visit(dive("a", { ...PIER, siteName: "salt pier", latitude: 12.09 }), other)).toBe(
      "import-b",
    );
    expect(visit(dive("a", { ...PIER, latitude: 13 }), other)).toBeUndefined();
    expect(visit(dive("a", { siteName: "Salt Pier", place: "bonaire" }), other)).toBe("import-b");
    expect(visit(dive("a", { siteName: "Salt Pier" }), other)).toBeUndefined();
    const farther = dive("c", {}, { ...PIER, latitude: 12.09 });
    expect(visit(dive("a", PIER), farther, other)).toBe("import-b");
    const reef = { siteName: "House Reef", place: "Santa Maria" };
    const portugal = dive("b", {}, { ...reef, country: "Portugal" });
    expect(visit(dive("a", { ...reef, country: "Cape Verde" }), portugal)).toBeUndefined();
    expect(visit(dive("a", reef), portugal)).toBe("import-b");
    expect(visit(dive("a", { ...PIER, siteName: "Karpata" }), other)).toBeUndefined();
  });
});
