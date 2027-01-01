import { describe, expect, it } from "vitest";
import { ALL_TRAITS, changedTraits, filledIn, offersOf } from "./around";
import type { DiveFields } from "./dive";
import { type Source, type Typed, toDive } from "./source";

const dive = (id: string, fields: Typed, imported?: DiveFields) => {
  const source = { id: `import-${id}`, kind: "ssi", key: id, fields: imported ?? {} };
  return toDive({ id, version: 1, fields, sources: imported ? [source as Source] : [] });
};
const reef: DiveFields = { date: "2024-03-04", latitude: 12.08, longitude: -68.28 };
const training: DiveFields = { purpose: "training", course: "Rescue Diver" };
const from = dive("from", { ...reef, ...training });
/** What another dive is offered, and whether that is likely. */
const near = (fields: Typed, imported?: DiveFields, source = from) =>
  Object.fromEntries(
    offersOf(source, [source, dive("other", { ...reef, ...fields }, imported)], ALL_TRAITS).map(
      ({ trait, dives }) => [trait, dives[0]?.isLikely],
    ),
  );

describe("offersOf", () => {
  it("finds dives up to three days away, also in another month", () => {
    const source = dive("from", { ...reef, ...training, date: "2024-02-28" });
    expect(near({ date: "2024-03-02" }, undefined, source)).toEqual({ purpose: true });
    expect(near({ date: "2024-03-03" }, undefined, source)).toEqual({});
    expect(near({ date: "2024-03" }, undefined, source)).toEqual({});
    expect(near({}, undefined, dive("from", training))).toEqual({});
  });

  it("goes by position, and by name if one is missing", () => {
    expect(near({ latitude: 12.3 })).toEqual({ purpose: true });
    expect(near({ latitude: 13 })).toEqual({});
    const named = (fields: DiveFields, other: DiveFields) => {
      const source = dive("from", { date: "2024-03-04", ...training, ...fields });
      return offersOf(source, [dive("other", { date: "2024-03-04", ...other })], ["purpose"]);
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
    expect(near({ purpose: "fun" })).toEqual({});
    expect(near(training)).toEqual({});
    expect(near({ cleared: ["purpose"] }, { purpose: "fun" })).toEqual({});
    expect(near({ purpose: "training" })).toEqual({ purpose: true });
    expect(near({ purpose: "training", course: "Nitrox" })).toEqual({});
  });

  it("offers training for a dive that is fun only by its import, but doesn't take it for likely", () => {
    expect(near({}, { purpose: "fun" })).toEqual({ purpose: false });
    expect(near({ purpose: "fun" }, { purpose: "fun" })).toEqual({});
    const typed = { id: "part", fields: { purpose: "fun" as const }, sources: [], filled: [] };
    expect(near({ combined: [typed] }, { purpose: "fun" })).toEqual({});
  });

  it("passes on fun only when the diver said so", () => {
    const imported = dive("from", reef, { purpose: "fun" });
    expect(near({}, undefined, imported)).toEqual({});
    expect(near({}, undefined, dive("from", { ...reef, purpose: "fun" }))).toEqual({
      purpose: true,
    });
  });

  it("takes weights for likely only on the same day, whatever comes with them", () => {
    const heavy = dive("from", { ...reef, ...training, weightKilograms: 6 });
    expect(near({}, undefined, heavy)).toEqual({ purpose: true, weightKilograms: true });
    expect(near({ date: "2024-03-05" }, undefined, heavy)).toEqual({
      purpose: true,
      weightKilograms: false,
    });
  });

  it("never puts an island in another country, nor guesses which tank", () => {
    const source = dive("from", {
      ...reef,
      place: "Bonaire",
      country: "Netherlands",
      tanks: [{ volumeLiters: 11.1, startBar: 200 }],
    });
    expect(near({ country: "Belgium", tanks: [{}, {}] }, undefined, source)).toEqual({});
    expect(near({ place: "Kralendijk", tanks: [{ volumeLiters: 12 }] }, undefined, source)).toEqual(
      { country: false },
    );
    expect(near({ tanks: [{ material: "steel" }] }, undefined, source)).toEqual({
      place: true,
      country: true,
      tank: true,
    });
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
    expect(filledIn(dive("bare", reef), from, ["tank"])).toEqual(reef);
  });
});

describe("changedTraits", () => {
  it("finds what has a new value, and not what was emptied", () => {
    expect(changedTraits({ purpose: "training", suit: "5 mm" }, training)).toEqual(["purpose"]);
    expect(changedTraits({}, { notes: "Windy", tanks: [{ startBar: 200 }] })).toEqual([]);
    expect(changedTraits({}, { tanks: [{ volumeLiters: 12 }] })).toEqual(["tank"]);
    expect(changedTraits({}, { albumLink: "https://photos.example/a" })).toEqual(["albumLink"]);
  });
});
