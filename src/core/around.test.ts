import { describe, expect, it } from "vitest";
import { ALL_TRAITS, changedTraits, filledIn, isLikely, neighboursOf } from "./around";
import type { DiveFields } from "./dive";
import { fieldsOf } from "./draft";
import { type Source, type Typed, toDive } from "./source";

const dive = (id: string, fields: Typed, imported?: DiveFields) => {
  const source = { id: `import-${id}`, kind: "ssi", key: id, fields: imported ?? {} };
  return toDive({ id, version: 1, fields, sources: imported ? [source as Source] : [] });
};
const reef: DiveFields = { date: "2024-03-04", latitude: 12.08, longitude: -68.28 };
const training: DiveFields = { purpose: "training", course: "Rescue Diver" };
const from = dive("from", { ...reef, ...training });
const near = (fields: Typed, imported?: DiveFields, source = from) =>
  neighboursOf(source, [source, dive("other", { ...reef, ...fields }, imported)], ALL_TRAITS)[0];

const likely = (fields: Typed, imported?: DiveFields, source = from) => {
  const found = near(fields, imported, source);
  return found && isLikely(found, found.traits);
};

describe("neighboursOf", () => {
  it("finds dives up to three days away, also in another month", () => {
    const source = dive("from", { ...reef, ...training, date: "2024-02-28" });
    expect(near({ date: "2024-03-02" }, undefined, source)).toBeDefined();
    expect(near({ date: "2024-03-03" }, undefined, source)).toBeUndefined();
    expect(near({ date: "2024-03" }, undefined, source)).toBeUndefined();
    expect(near({}, undefined, dive("from", training))).toBeUndefined();
  });

  it("goes by position, and by name if one is missing", () => {
    expect(near({ latitude: 12.3 })).toBeDefined();
    expect(near({ latitude: 13 })).toBeUndefined();
    const named = (fields: DiveFields, other: DiveFields) => {
      const source = dive("from", { date: "2024-03-04", ...training, ...fields });
      return neighboursOf(source, [dive("other", { date: "2024-03-04", ...other })], ["purpose"]);
    };
    expect(named({ place: "Curaçao" }, { place: "curacao" })).toHaveLength(1);
    expect(named({ place: "Bonaire" }, { place: "Curaçao" })).toHaveLength(0);
    expect(named({ siteName: "House Reef" }, { siteName: "House Reef" })).toHaveLength(1);
    expect(
      named({ siteName: "Reef", country: "Fiji" }, { siteName: "Reef", country: "Egypt" }),
    ).toHaveLength(0);
    expect(named({ place: "Bonaire" }, {})).toHaveLength(0);
  });

  it("leaves out what a dive says already, and what was emptied on purpose", () => {
    expect(near({ purpose: "fun" })).toBeUndefined();
    expect(near(training)).toBeUndefined();
    expect(near({ cleared: ["purpose"] }, { purpose: "fun" })).toBeUndefined();
    expect(near({ purpose: "training" })?.traits).toEqual(["purpose"]);
    expect(near({ purpose: "training", course: "Nitrox" })).toBeUndefined();
  });

  it("offers training for a dive that is fun only by its import, but doesn't take it for likely", () => {
    const other = near({}, { purpose: "fun" });
    expect(other).toMatchObject({ traits: ["purpose"], isFun: true });
    expect(likely({}, { purpose: "fun" })).toBe(false);
    expect(near({ purpose: "fun" }, { purpose: "fun" })).toBeUndefined();
    const typed = { id: "part", fields: { purpose: "fun" as const }, sources: [], filled: [] };
    expect(near({ combined: [typed] }, { purpose: "fun" })).toBeUndefined();
    expect(near({}, { ...training }, dive("from", { ...reef, purpose: "fun" }))).toBeUndefined();
  });

  it("takes weights for likely only on the same day", () => {
    const heavy = dive("from", { ...reef, weightKilograms: 6 });
    expect(likely({}, undefined, heavy)).toBe(true);
    expect(likely({ date: "2024-03-05" }, undefined, heavy)).toBe(false);
    expect(likely({ date: "2024-03-05" })).toBe(true);
  });

  it("never puts an island in another country, nor guesses which tank", () => {
    const source = dive("from", {
      ...reef,
      place: "Bonaire",
      country: "Netherlands",
      tanks: [{ volumeLiters: 11.1, material: "aluminium", startBar: 200 }],
    });
    expect(near({ country: "Belgium", tanks: [{}, {}] }, undefined, source)).toBeUndefined();
    expect(near({ country: "Netherlands" }, undefined, source)?.traits).toEqual([
      "location",
      "tank",
    ]);
    expect(
      near({ place: "Bonaire", tanks: [{ volumeLiters: 12 }] }, undefined, source)?.traits,
    ).toEqual(["location"]);
  });
});

describe("filledIn", () => {
  it("adds only what was asked for, and keeps the rest", () => {
    const source = dive("from", {
      ...reef,
      ...training,
      suit: "5 mm",
      tanks: [{ volumeLiters: 11.1, startBar: 200 }],
    });
    const other = dive("other", { ...reef, notes: "Windy", tanks: [{ startBar: 180 }] });
    expect(filledIn(other, source, ["purpose", "tank"])).toEqual({
      ...reef,
      ...training,
      notes: "Windy",
      tanks: [{ volumeLiters: 11.1, startBar: 180 }],
    });
    expect(filledIn(other, source, [])).toEqual(fieldsOf(other));
  });
});

describe("changedTraits", () => {
  it("finds what has a new value, and not what was emptied", () => {
    expect(changedTraits({ purpose: "training", suit: "5 mm" }, training)).toEqual(["purpose"]);
    expect(changedTraits({}, { notes: "Windy", tanks: [{ startBar: 200 }] })).toEqual([]);
    expect(changedTraits({}, { tanks: [{ volumeLiters: 12 }] })).toEqual(["tank"]);
  });
});
