import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { logbook } from "../../fixtures/logbook";
import type { DiveFields } from "./dive";
import {
  combine,
  likelyPairs,
  type Regroup,
  regroup,
  regroupSchema,
  sameDay,
  separate,
} from "./match";
import { readFile } from "./read";
import { type SourceKind, type StoredDive, shownFields, type Typed, typedFrom } from "./source";

const dive = (id: string, imported: DiveFields, kind?: SourceKind, typed: Typed = {}) =>
  ({
    id,
    version: 1,
    fields: kind ? typed : { ...imported, ...typed },
    sources: kind ? [{ id: `${id}-source`, kind, key: id, fields: imported }] : [],
  }) satisfies StoredDive;

const pairs = (...dives: StoredDive[]) => likelyPairs(dives).map(([a, b]) => `${a.id}${b.id}`);
const DAY = "2026-03-12";
function only<T>(one: T | undefined): T {
  if (one === undefined) throw new Error("nothing there");
  return one;
}
const at = (latitude: number, longitude: number) => ({ latitude, longitude });

describe("finding the same dive twice", () => {
  it("finds the made-up dives that are in both files, and no others", () => {
    const files = readdirSync("fixtures/suunto").map((name) => `suunto/${name}`);
    const dives = ["ssi/export.json", ...files].flatMap((name) => {
      const result = readFile(readFileSync(`fixtures/${name}`, "utf8"));
      return "found" in result
        ? result.found.map(({ source }) => ({
            id: `${name} ${source.key}`,
            version: 1,
            fields: {},
            sources: [{ ...source, id: source.key }],
          }))
        : [];
    });
    const both = logbook.filter(({ ssi, watch }) => ssi && watch);
    const found = likelyPairs(dives);
    expect(found.map(([a]) => shownFields(a.fields, a.sources).siteName).sort()).toEqual(
      both.map(({ dive: { siteName } }) => siteName).sort(),
    );
  });

  it("doesn't offer the next dive of the day beside the one at the same time", () => {
    const like = { date: DAY, durationSeconds: 2700, maxDepthMeters: 18 };
    const watch = (id: string, entryTime: string) => dive(id, { ...like, entryTime }, "suunto");
    const [first, second] = [watch("a", "13:07"), watch("b", "17:11")];
    const ssi = (typed: Typed = {}) => dive("c", { ...like, entryTime: "13:00" }, "ssi", typed);
    expect(pairs(second, first, ssi())).toEqual(["ac"]);
    // Unless that one was said to be another dive.
    expect(pairs(second, first, ssi({ differentFrom: ["a"] }))).toEqual(["bc"]);
    // Alone, it could be a clock still set to home.
    expect(pairs(second, ssi())).toEqual(["bc"]);
  });

  it("still offers the right dives when a wrong clock puts one at the time of another", () => {
    const deep = { date: DAY, durationSeconds: 2700, maxDepthMeters: 30 };
    const long = { date: DAY, durationSeconds: 3600, maxDepthMeters: 12 };
    const found = pairs(
      dive("a", { ...deep, entryTime: "13:00" }, "ssi"),
      dive("b", { ...long, entryTime: "15:00" }, "ssi"),
      dive("c", { ...deep, entryTime: "15:00" }, "suunto"),
      dive("d", { ...long, entryTime: "17:00" }, "suunto"),
    );
    expect(found).toEqual(expect.arrayContaining(["ac", "bd"]));
  });

  it("goes by overlapping times", () => {
    const watch = dive("a", { date: DAY, entryTime: "10:05", durationSeconds: 2700 }, "suunto");
    const ssi = (entryTime: string) => dive("b", { date: DAY, entryTime }, "ssi");
    expect(pairs(watch, ssi("10:00"))).toEqual(["ab"]);
    expect(pairs(watch, ssi("10:49"))).toEqual(["ab"]);
    expect(pairs(watch, ssi("11:30"))).toEqual([]);
    const late = dive(
      "a",
      { date: "2026-02-28", entryTime: "23:58", durationSeconds: 0 },
      "suunto",
    );
    const early = dive("b", { date: "2026-03-01", entryTime: "00:02", durationSeconds: 0 }, "ssi");
    expect(pairs(late, early)).toEqual(["ab"]);
    expect(sameDay(early, [late]).map(({ id }) => id)).toEqual(["a"]);
  });

  it("goes by depth and dive time when there is no time, or the clock was wrong", () => {
    const watch = dive(
      "a",
      { date: DAY, entryTime: "10:05", durationSeconds: 2700, maxDepthMeters: 30 },
      "suunto",
    );
    expect(pairs(watch, dive("b", { date: DAY, maxDepthMeters: 29 }))).toEqual(["ab"]);
    expect(pairs(watch, dive("b", { date: DAY, maxDepthMeters: 18 }))).toEqual([]);
    const [deep, deeper] = [40, 44.2].map((maxDepthMeters, index) =>
      dive(`${index}`, { date: DAY, maxDepthMeters }),
    ) as [StoredDive, StoredDive];
    expect([pairs(deep, deeper), pairs(deeper, deep)]).toEqual([["01"], ["10"]]);
    expect(pairs(watch, dive("b", { date: DAY }))).toEqual([]);
    const home = { date: DAY, entryTime: "16:05" };
    expect(pairs(watch, dive("b", { ...home, maxDepthMeters: 30 }))).toEqual([]);
    expect(pairs(watch, dive("b", { ...home, maxDepthMeters: 30, durationSeconds: 2640 }))).toEqual(
      ["ab"],
    );
    expect(pairs(watch, dive("b", { date: "2026-03", maxDepthMeters: 30 }))).toEqual([]);
  });

  it("can offer every other dive of the day", () => {
    const a = dive("a", { date: DAY }, "suunto", { differentFrom: ["b"] });
    const others = [
      dive("b", { date: DAY }),
      dive("c", { date: DAY }, "suunto"),
      dive("d", { date: "2026-03-13" }),
      dive("e", {}),
    ];
    const year = (id: string) => dive(id, { date: "2014" });
    expect(sameDay(year("a"), [year("b")])).toEqual([]);
    expect(sameDay(a, [a, ...others]).map(({ id }) => id)).toEqual(["b"]);
    expect(sameDay(dive("e", {}), [a, dive("f", {})])).toEqual([]);
  });

  it("never offers two dives from one watch, or a pair that was turned down", () => {
    const same = { date: DAY, entryTime: "10:05" };
    expect(pairs(dive("a", same, "suunto"), dive("b", same, "suunto"))).toEqual([]);
    const turnedDown = dive("b", same, "ssi", { differentFrom: ["a"] });
    expect(pairs(dive("a", same, "suunto"), turnedDown)).toEqual([]);
    expect(pairs(turnedDown, dive("a", same, "suunto"))).toEqual([]);
  });
});

it("isn't stopped by a day with thousands of dives", () => {
  const many = Array.from({ length: 5000 }, (_, index) =>
    dive(`${index}`, { date: DAY, entryTime: "10:00" }),
  );
  expect(likelyPairs(many)).toEqual([]);
});

describe("combining two dives", () => {
  const typed = dive("a", { siteName: "Salt Pier", notes: "Mine" });
  const watch = dive("b", { date: DAY, maxDepthMeters: 30.1, avgDepthMeters: 12 }, "suunto", {
    notes: "Theirs",
    rating: 4,
    cleared: ["avgDepthMeters"],
  });
  const apply = (change: Regroup, all: StoredDive[] = [typed, watch]) => regroup(all, change, 2);
  const [one] = apply(combine(typed, watch));
  if (!one) throw new Error("nothing left");

  it("keeps what was typed first, and fills the gaps from the other", () => {
    expect(shownFields(one.fields, one.sources)).toEqual({
      siteName: "Salt Pier",
      notes: "Mine",
      rating: 4,
      date: DAY,
      maxDepthMeters: 30.1,
    });
  });

  it("can be undone completely, and isn't offered again", () => {
    const [part] = one.fields.combined ?? [];
    if (!part) throw new Error("nothing to undo");
    const [a, b] = apply(separate(one, part), [one]);
    expect(a?.fields).toEqual({ ...typed.fields, differentFrom: ["b"] });
    expect(b).toEqual({ ...watch, version: 2 });
    expect(likelyPairs([a, b] as StoredDive[])).toEqual([]);
  });

  it("keeps later edits when it is undone", () => {
    const [part] = one.fields.combined ?? [];
    if (!part) throw new Error("nothing to undo");
    const edited = { ...one, fields: { ...one.fields, rating: 5, suit: "3 mm" } };
    const [a, b] = apply(separate(edited, part), [one]);
    expect(a?.fields).toMatchObject({ rating: 5, suit: "3 mm", notes: "Mine" });
    expect(b?.fields.rating).toBe(4);
  });

  it("gives back what was typed after an edit, even if an import says the same", () => {
    const hand = dive("h", { date: DAY, siteName: "Salt Pier", rating: 4 });
    const [both] = regroup([hand, watch], combine(hand, watch), 2);
    const [part] = both?.fields.combined ?? [];
    if (!both || !part) throw new Error("nothing to undo");
    const shown = shownFields(both.fields, both.sources);
    const edited = { ...both, fields: typedFrom({ ...shown, suit: "3 mm" }, both) };
    const [a, b] = regroup([edited], separate(edited, part), 3);
    expect(a?.fields).toEqual({ ...hand.fields, suit: "3 mm", differentFrom: ["b"] });
    expect(b?.fields).toEqual(watch.fields);
  });

  it("can take in a third dive, and let go of either", () => {
    const ssi = dive("c", { date: DAY, siteName: "SALT PIER" }, "ssi");
    const all = [typed, watch, ssi];
    const [three] = apply(combine(one, ssi), all);
    expect(three?.fields.combined?.map(({ id }) => id)).toEqual(["b", "c"]);
    const [part] = three?.fields.combined ?? [];
    if (!three || !part) throw new Error("nothing to undo");
    const [a] = apply(separate(three, part), [three]);
    expect(a?.sources.map(({ kind }) => kind)).toEqual(["ssi"]);
    expect(a?.fields.combined?.map(({ id }) => id)).toEqual(["c"]);
  });

  it("can take in a dive that was combined itself, and undo both", () => {
    const mine = dive("x", { siteName: "Salt Pier", suit: "3 mm", rating: 5 });
    const [all] = regroup([mine, one], combine(mine, one), 3);
    if (!all) throw new Error("nothing left");
    expect(shownFields(all.fields, all.sources)).toMatchObject({ rating: 5, notes: "Mine" });
    const [part] = all.fields.combined ?? [];
    if (!part) throw new Error("nothing to undo");
    const [a, b] = regroup([all], separate(all, part), 4);
    expect(a).toEqual({ ...mine, version: 4, fields: { ...mine.fields, differentFrom: ["a"] } });
    expect(b).toEqual({ ...one, version: 4 });
    const [inner] = b?.fields.combined ?? [];
    if (!b || !inner) throw new Error("nothing to undo");
    expect(regroup([b], separate(b, inner), 5).map(({ sources }) => sources.length)).toEqual([
      0, 1,
    ]);
  });

  it("puts what was typed for either above what was imported for either", () => {
    const suunto = dive("s", { date: DAY, maxDepthMeters: 30, ...at(12, -68) }, "suunto");
    const hand = dive("h", { date: DAY, entryTime: "10:00", maxDepthMeters: 31 });
    const [both] = regroup([suunto, hand], combine(suunto, hand), 2);
    expect(both && shownFields(both.fields, both.sources)).toMatchObject({
      maxDepthMeters: 31,
      entryTime: "10:00",
      ...at(12, -68),
    });
    const moved = dive("m", at(12.1, -68.1), "ssi", { latitude: 12.2 });
    const [placed] = regroup([suunto, moved], combine(suunto, moved), 2);
    expect(placed && shownFields(placed.fields, placed.sources)).toMatchObject(at(12.2, -68.1));
  });

  it("fills the gap that one part leaves from another", () => {
    const [first, second, third] = [
      dive("a", {}),
      dive("b", { rating: 4 }),
      dive("c", { rating: 5 }),
    ];
    const [two] = regroup([first, second], combine(first, second), 2);
    const [three] = two ? regroup([two, third], combine(two, third), 3) : [];
    const [b, c] = three?.fields.combined ?? [];
    if (!three || !b || !c) throw new Error("nothing to undo");
    const [left] = regroup([three], separate(three, b), 4);
    expect(left?.fields.rating).toBe(5);
    const [part] = left?.fields.combined ?? [];
    if (!left || !part) throw new Error("nothing to undo");
    expect(regroup([left], separate(left, part), 5)[0]?.fields).toEqual({
      differentFrom: ["b", "c"],
    });
  });

  describe("with a tank typed for one and imported for the other", () => {
    const hand = dive("a", {}, undefined, { tanks: [{ volumeLiters: 12 }] });
    const suunto = dive("b", { tanks: [{ startBar: 200, endBar: 50 }] }, "suunto");
    const both = [{ volumeLiters: 12, startBar: 200, endBar: 50 }];
    const shown = ({ fields, sources }: StoredDive) => shownFields(fields, sources);

    it.each([
      [hand, suunto],
      [suunto, hand],
    ])("shows both, and undoes it exactly", (first, second) => {
      const [one] = regroup([first, second], combine(first, second), 2);
      const [part] = one?.fields.combined ?? [];
      if (!one || !part) throw new Error("nothing to undo");
      expect(shown(one).tanks).toEqual(both);
      // Something else was changed in between.
      const fields = typedFrom({ ...shown(one), rating: 4 }, one);
      const [left, apart] = regroup([one], separate({ ...one, fields }, part), 3);
      expect(left?.fields).toEqual({ ...first.fields, rating: 4, differentFrom: [second.id] });
      expect(apart?.fields).toEqual(second.fields);
      expect(regroupSchema.safeParse(combine(first, second)).success).toBe(true);
    });

    it.each([
      [hand, suunto],
      [suunto, hand],
    ])("keeps the pressures with their import when the tank is changed", (first, second) => {
      const [one] = regroup([first, second], combine(first, second), 2);
      const [part] = one?.fields.combined ?? [];
      if (!one || !part) throw new Error("nothing to undo");
      const tanks = [{ ...both[0], material: "steel" as const }];
      const changed = { ...one, fields: typedFrom({ ...shown(one), tanks }, one) };
      expect(shown(changed).tanks).toEqual(tanks);
      expect(changed.fields.tanks).toEqual([{ volumeLiters: 12, material: "steel" }]);
      const [left] = regroup([changed], separate(changed, part), 3);
      expect(left?.fields.tanks).toEqual([{ volumeLiters: 12, material: "steel" }]);
      // The pressures are still there only if their import is.
      expect(left && shown(left).tanks).toEqual(first === hand ? left?.fields.tanks : tanks);
    });

    it("keeps filling them when a third dive joins or leaves", () => {
      const [one] = regroup([hand, suunto], combine(hand, suunto), 2);
      const ssi = dive("c", { tanks: [{ endBar: 60, oxygenPercent: 32 }] }, "ssi");
      if (!one) throw new Error("nothing left");
      const all = [{ ...both[0], oxygenPercent: 32 }];
      for (const [first, second] of [
        [one, ssi],
        [ssi, one],
      ] as const) {
        const [three] = regroup([first, second], combine(first, second), 3);
        const part = three?.fields.combined?.at(-1);
        if (!three || !part) throw new Error("nothing to undo");
        expect(shown(three).tanks).toEqual(all);
        // The imported details are never copied into the typed ones.
        expect(three.fields.tanks).toEqual(hand.fields.tanks);
        const [left, apart] = regroup([three], separate(three, part), 4);
        expect(left && shown(left)).toEqual(shown(first));
        expect(apart?.fields).toEqual(second.fields);
      }
    });

    it("keeps a typed detail that an import has as well", () => {
      const typed = { ...hand, fields: { tanks: [{ volumeLiters: 12, startBar: 200 }] } };
      const [one] = regroup([typed, suunto], combine(typed, suunto), 2);
      if (!one) throw new Error("nothing left");
      const changed = typedFrom({ ...shown(one), rating: 4 }, one);
      expect(changed.tanks).toEqual(typed.fields.tanks);
    });

    it("leaves no empty tank when all that was typed is removed", () => {
      const [one] = regroup([hand, suunto], combine(hand, suunto), 2);
      const [part] = one?.fields.combined ?? [];
      if (!one || !part) throw new Error("nothing to undo");
      const tanks = [{ startBar: 200, endBar: 50 }];
      const changed = { ...one, fields: typedFrom({ ...shown(one), tanks }, one) };
      expect(shown(changed).tanks).toEqual(tanks);
      const [left] = regroup([changed], separate(changed, part), 3);
      expect(left?.fields.tanks).toBeUndefined();
    });

    it("keeps no empty tank for a second one that is only imported", () => {
      const twin = dive("b", { tanks: [{ startBar: 200 }, { startBar: 180 }] }, "suunto");
      const [one] = regroup([hand, twin], combine(hand, twin), 2);
      if (!one) throw new Error("nothing left");
      expect(typedFrom({ ...shown(one), rating: 4 }, one).tanks).toEqual(hand.fields.tanks);
    });

    it("fills another typed tank when the first one leaves", () => {
      const third = dive("c", {}, undefined, { tanks: [{ volumeLiters: 15 }] });
      const [one] = regroup([suunto, hand], combine(suunto, hand), 2);
      const [three] = one ? regroup([one, third], combine(one, third), 3) : [];
      const part = three?.fields.combined?.[0];
      if (!three || !part) throw new Error("nothing to undo");
      expect(shown(three).tanks).toEqual(both);
      const [left] = regroup([three], separate(three, part), 4);
      expect(left && shown(left).tanks).toEqual([{ ...both[0], volumeLiters: 15 }]);
    });

    const corrected = dive("a", { tanks: [{ volumeLiters: 11 }] }, "ssi", hand.fields);
    it.each([
      [corrected, suunto],
      [suunto, corrected],
    ])("fills a size typed over an import too, if nothing was removed", (first, second) => {
      const [one] = regroup([first, second], combine(first, second), 2);
      const part = one?.fields.combined?.[0];
      if (!one || !part) throw new Error("nothing to undo");
      expect(shown(one).tanks).toEqual(both);
      const [left, gone] = regroup([one], separate(one, part), 3);
      expect(left && shown(left).tanks).toEqual(shown(first).tanks);
      expect(gone && shown(gone).tanks).toEqual(shown(second).tanks);
    });

    describe("when the dive that gave the tank leaves", () => {
      const nothing = dive("n", {});
      const third = dive("c", {}, undefined, { tanks: [{ volumeLiters: 15 }] });
      const without = (...dives: StoredDive[]) => {
        const all = dives.reduce((one, next) => {
          const [made] = regroup([one, next], combine(one, next), 2);
          return made ?? one;
        });
        const part = all.fields.combined?.find(({ id }) => id === hand.id);
        if (!part) throw new Error("nothing to undo");
        return separate(all, part);
      };
      const tanksOf = (made: Regroup, ...dives: StoredDive[]) => {
        const sources = dives.flatMap((one) => one.sources);
        const [left] = made.to;
        return (
          left &&
          shownFields(
            left.fields,
            sources.filter(({ id }) => left.sources.includes(id)),
          ).tanks
        );
      };

      it("fills the next one from a third dive's import", () => {
        const made = without(nothing, hand, suunto, third);
        expect(tanksOf(made, suunto)).toEqual([{ ...both[0], volumeLiters: 15 }]);
      });

      it("doesn't fill it from tanks that were cleared", () => {
        const none = { ...suunto, fields: { cleared: ["tanks" as const] } };
        const made = without(nothing, hand, third, none);
        expect(tanksOf(made, none)).toEqual([{ volumeLiters: 15 }]);
      });

      it("names each import once, even if two parts share it", () => {
        const made = without(nothing, hand, third, suunto, { ...suunto, id: "e" });
        expect(made.to[0]?.fields.tanksFrom).toEqual(["b-source"]);
      });
    });

    it("keeps what was filled when it joins a dive without tanks, though another's were cleared", () => {
      const rejected = dive("c", { tanks: [{ oxygenPercent: 32 }] }, "ssi", { cleared: ["tanks"] });
      const [one] = regroup([hand, suunto], combine(hand, suunto), 2);
      const [three] = one ? regroup([one, rejected], combine(one, rejected), 3) : [];
      if (!three) throw new Error("nothing left");
      const nothing = dive("n", {});
      const [all] = regroup([nothing, three], combine(nothing, three), 4);
      expect(all && shown(all).tanks).toEqual(both);
    });

    it("keeps what an import may not fill in out of sight when all that was typed is removed", () => {
      const rejected = dive("c", { tanks: [{ oxygenPercent: 32 }] }, "ssi", { cleared: ["tanks"] });
      const [one] = regroup([hand, suunto], combine(hand, suunto), 2);
      const [three] = one ? regroup([one, rejected], combine(one, rejected), 3) : [];
      if (!three) throw new Error("nothing left");
      const { tanks } = shown(suunto);
      const changed = { ...three, fields: typedFrom({ ...shown(three), tanks }, three) };
      expect(shown(changed).tanks).toEqual(tanks);
    });

    it("ignores imports it doesn't have", () => {
      const odd = { ...hand, fields: { ...hand.fields, tanksFrom: ["v", "w", "x", "y", "z"] } };
      const made = combine(odd, suunto);
      expect(made.to[0]?.fields.tanksFrom).toEqual(["b-source"]);
      expect(regroupSchema.safeParse(made).success).toBe(true);
    });

    it("doesn't bring back what was changed by hand", () => {
      const [one] = regroup([hand, suunto], combine(hand, suunto), 2);
      if (!one) throw new Error("nothing left");
      const tanks = [{ volumeLiters: 12, startBar: 200 }];
      const changed = { ...one, fields: typedFrom({ ...shown(one), tanks }, one) };
      expect(shown(changed).tanks).toEqual(tanks);
      // Its own import had pressures, and they were removed.
      const own = { ...suunto, fields: typedFrom({ tanks: [{ volumeLiters: 12 }] }, suunto) };
      const ssi = dive("c", { tanks: [{ endBar: 60 }] }, "ssi");
      const [other] = regroup([own, ssi], combine(own, ssi), 2);
      expect(other && shown(other).tanks).toEqual([{ volumeLiters: 12 }]);
      // Also not when that joins a dive whose gaps are filled.
      const removed = dive("c", { tanks: [{ endBar: 60, oxygenPercent: 32 }] }, "ssi", {
        tanks: [{ endBar: 60 }],
      });
      const [three] = regroup([one, removed], combine(one, removed), 3);
      expect(three && shown(three).tanks).toEqual(both);
      // Nor when the other's tanks were cleared.
      const none = { ...suunto, fields: { cleared: ["tanks" as const] } };
      const [bare] = regroup([hand, none], combine(hand, none), 2);
      expect(bare && shown(bare).tanks).toEqual([{ volumeLiters: 12 }]);
    });
  });

  describe("with something removed by hand", () => {
    const hand = dive("h", {}, undefined, { tanks: [{ volumeLiters: 12 }] });
    const suunto = dive("w", { tanks: [{ startBar: 200, endBar: 50 }] }, "suunto");
    const size = { tanks: [{ volumeLiters: 11, oxygenPercent: 32 }] };
    const kinds: StoredDive[] = [
      hand,
      suunto,
      dive("n", {}),
      dive("i", {}, undefined, { tanks: [{ volumeLiters: 15 }] }),
      dive("s", { tanks: [{ volumeLiters: 10, endBar: 60 }] }, "ssi"),
      dive("c", size, "ssi", { tanks: [{ volumeLiters: 13, oxygenPercent: 32 }] }),
      dive("r", size, "ssi", { tanks: [{ volumeLiters: 14 }] }),
      dive("z", size, "ssi", { cleared: ["tanks"] }),
    ];
    const tankOf = ({ fields, sources }: StoredDive) => shownFields(fields, sources).tanks?.[0];
    const join = (a: StoredDive, b: StoredDive) => only(regroup([a, b], combine(a, b), 2)[0]);
    const takeOut = (from: StoredDive, id: string) => {
      const part = from.fields.combined?.find((one) => one.id === id);
      const [left, apart] = regroup([from], separate(from, only(part)), 3);
      return [only(left), only(apart)] as const;
    };
    const edit = (one: StoredDive, change: DiveFields) => ({
      ...one,
      fields: typedFrom({ ...shownFields(one.fields, one.sources), ...change }, one),
    });
    const remove = (one: StoredDive, detail: string) => {
      const kept = Object.entries(tankOf(one) ?? {}).filter(([key]) => key !== detail);
      return edit(one, { tanks: kept.length > 0 ? [Object.fromEntries(kept)] : undefined });
    };
    const inOrders = (length: number): StoredDive[][] =>
      length === 0
        ? [[]]
        : inOrders(length - 1).flatMap((few) =>
            kinds.filter((one) => !few.includes(one)).map((one) => [...few, one]),
          );

    it("leaves nothing of the watch behind when it leaves", () => {
      const changed = remove(join(hand, suunto), "endBar");
      expect(changed.fields).toMatchObject({ tanks: hand.fields.tanks, tanksFrom: ["w-source"] });
      expect(tankOf(changed)).toEqual({ volumeLiters: 12, startBar: 200 });
      const [left, apart] = takeOut(changed, "w");
      expect(tankOf(left)).toEqual({ volumeLiters: 12 });
      expect(apart.fields).toEqual(suunto.fields);
      // It stays removed when the two are combined again, also after another change, until it is typed.
      const again = join(edit(left, { rating: 4 }), suunto);
      expect(tankOf(again)).toEqual({ volumeLiters: 12, startBar: 200 });
      const typed = edit(again, { tanks: [{ volumeLiters: 12, startBar: 200, endBar: 50 }] });
      expect(typed.fields.removedFromTanks).toBeUndefined();
    });

    it("does so for a corrected size too, and when the size is removed as well", () => {
      const corrected = only(kinds.find(({ id }) => id === "c"));
      const changed = remove(join(corrected, suunto), "startBar");
      expect(tankOf(takeOut(changed, "w")[0])).toEqual(tankOf(corrected));
      const none = remove(remove(changed, "volumeLiters"), "oxygenPercent");
      expect(tankOf(none)).toEqual({ endBar: 50 });
      expect(tankOf(takeOut(none, "w")[0])).toBeUndefined();
    });

    it("lets a further import fill what wasn't removed", () => {
      const changed = remove(join(hand, suunto), "endBar");
      const ssi = dive("s", { tanks: [{ endBar: 60, oxygenPercent: 32 }] }, "ssi");
      const all = { volumeLiters: 12, startBar: 200, oxygenPercent: 32 };
      expect(tankOf(join(changed, ssi))).toEqual(all);
      // What was removed goes with the tank, whichever dive it is on.
      expect(tankOf(join(ssi, changed))).toEqual(all);
      expect(takeOut(join(ssi, changed), "h")[1].fields).toEqual(changed.fields);
    });

    it("can lose a whole tank", () => {
      const twin = dive("w", { tanks: [{ startBar: 200 }, { startBar: 180 }] }, "suunto");
      const tanks = [{ volumeLiters: 12, startBar: 200 }];
      const changed = edit(join(hand, twin), { tanks });
      expect(shownFields(changed.fields, changed.sources).tanks).toEqual(tanks);
      expect(takeOut(changed, "w")[0].fields.tanks).toEqual(hand.fields.tanks);
    });

    it("shows the same after a dive leaves as if it had never been there", () => {
      for (const dives of inOrders(3)) {
        for (const gone of dives.slice(1)) {
          const [left] = takeOut(dives.reduce(join), gone.id);
          const rest = dives.filter((one) => one !== gone).reduce(join);
          expect(tankOf(left), `${dives.map(({ id }) => id)} without ${gone.id}`).toEqual(
            tankOf(rest),
          );
        }
      }
    });

    it("keeps out what was removed, in any order, and still undoes exactly", () => {
      for (const [first, second, third] of inOrders(3) as [StoredDive, StoredDive, StoredDive][]) {
        const two = join(first, second);
        for (const detail of Object.keys(tankOf(two) ?? {}) as "endBar"[]) {
          const about = `${first.id}${second.id}${third.id} without ${detail}`;
          const changed = remove(two, detail);
          const { [detail]: _, ...kept } = tankOf(two) ?? {};
          expect(tankOf(changed) ?? {}, about).toEqual(kept);
          const [left, apart] = takeOut(join(changed, third), third.id);
          expect(left.fields, about).toEqual({ ...changed.fields, differentFrom: [third.id] });
          expect(apart.fields, about).toEqual(third.fields);
          expect(takeOut(changed, second.id)[1].fields, about).toEqual(second.fields);
          // Only an import can bring something back. What was typed for one dive isn't on the other.
          const imported = two.sources.some(({ fields }) => fields.tanks?.[0]?.[detail]);
          if (!imported || !tankOf(changed)) continue;
          const [without, back] = takeOut(changed, second.id);
          // With nothing typed left there is no tank to remember it for.
          if (!without.fields.tanks && second.sources.length > 0) continue;
          expect(tankOf(join(without, back))?.[detail], about).toBeUndefined();
        }
      }
    });

    it("remembers it when the tanks of another part take over", () => {
      const changed = remove(join(hand, suunto), "endBar");
      const plain = only(kinds.find(({ id }) => id === "n"));
      const other = only(kinds.find(({ id }) => id === "i"));
      const [left] = takeOut(join(join(plain, other), changed), "i");
      expect(tankOf(left)).toEqual(tankOf(changed));
      expect(left.fields.removedFromTanks).toEqual(changed.fields.removedFromTanks);
    });

    it("remembers what went when the whole tank was emptied first", () => {
      const refill = (one: StoredDive) =>
        edit(edit(one, { tanks: undefined }), { tanks: [{ volumeLiters: 12 }] });
      const ssi = dive("s", { tanks: [{ endBar: 60 }] }, "ssi");
      expect(tankOf(join(refill(suunto), ssi))).toEqual({ volumeLiters: 12 });
      const [left, apart] = takeOut(refill(join(hand, suunto)), "w");
      expect(tankOf(join(left, apart))).toEqual({ volumeLiters: 12 });
    });

    it("fills the gaps of dives that were combined before", () => {
      const corrected = only(kinds.find(({ id }) => id === "r"));
      const nested = join(dive("n", { rating: 3 }), join(hand, corrected));
      expect(tankOf(join(nested, suunto))).toMatchObject({ volumeLiters: 12, startBar: 200 });
    });

    it("doesn't bring back another dive's tank once a further one came and went", () => {
      const other = only(kinds.find(({ id }) => id === "i"));
      const emptied = remove(join(join(hand, other), suunto), "volumeLiters");
      const [left] = takeOut(emptied, "w");
      expect(tankOf(left)).toBeUndefined();
      const further = dive("e", {}, undefined, { tanks: [{ volumeLiters: 9 }] });
      expect(tankOf(takeOut(join(left, further), "e")[0])).toBeUndefined();
    });

    it("doesn't bring back a value that another dive gave", () => {
      const rated = dive("b", { rating: 4 });
      const one = edit(join(dive("n", {}), rated), { rating: undefined });
      expect(one.fields.cleared).toEqual(["rating"]);
      const none = dive("c", { rating: 3 }, "ssi", { cleared: ["rating"] });
      const [left] = takeOut(join(one, none), "c");
      expect(shownFields(left.fields, left.sources).rating).toBeUndefined();
    });
  });

  it("never puts a time with another dive's date", () => {
    const late = dive("a", { date: "2026-03-12", entryTime: "23:58" }, "ssi", {
      date: "2026-03-12",
    });
    const early = dive("b", { date: "2026-03-13", entryTime: "00:02", utcOffsetMinutes: 60 });
    const [both] = regroup([late, early], combine(late, early), 2);
    expect(both && shownFields(both.fields, both.sources)).toEqual({
      date: "2026-03-12",
      entryTime: "23:58",
    });
  });

  it("keeps a course with the dive that was training", () => {
    const fun = dive("a", { purpose: "fun" });
    const training = dive("b", { purpose: "training", course: "Rescue Diver" });
    const { fields } = only(regroup([fun, training], combine(fun, training), 2)[0]);
    expect(fields).toMatchObject({ purpose: "fun" });
    expect(fields).not.toHaveProperty("course");

    const open = dive("c", { notes: "Cold" });
    const both = only(regroup([open, training], combine(open, training), 2)[0]);
    const part = only(both.fields.combined?.[0]);
    const corrected = { ...both, fields: { ...both.fields, course: "Advanced" } };
    const [first] = regroup([corrected], separate(corrected, part), 3);
    expect(first?.fields).toMatchObject({ purpose: "training", course: "Advanced" });
  });

  it("never puts together half of two times or positions", () => {
    const ssi = dive("a", { date: "2026-03-12", entryTime: "23:50", ...at(12.1, -68.1) }, "ssi", {
      entryTime: "23:58",
      latitude: 12.2,
    });
    const suunto = dive("b", { date: "2026-03-13", entryTime: "00:01", ...at(12, -68) }, "suunto");
    const [both] = regroup([ssi, suunto], combine(ssi, suunto), 2);
    expect(both && shownFields(both.fields, both.sources)).toEqual({
      date: "2026-03-12",
      entryTime: "23:58",
      ...at(12.2, -68.1),
    });

    const hand = dive("h", at(50, 5));
    const [placed] = regroup([suunto, hand], combine(suunto, hand), 2);
    const [part] = placed?.fields.combined ?? [];
    if (!placed || !part) throw new Error("nothing to undo");
    const moved = { ...placed, fields: { ...placed.fields, longitude: 5.5 } };
    expect(regroup([moved], separate(moved, part), 3)[0]?.fields).toMatchObject(at(50, 5.5));
  });

  it("can be undone when a backup came back without the import, or beside the same dive", () => {
    const [part] = one.fields.combined ?? [];
    if (!part) throw new Error("nothing to undo");
    const { to } = separate({ ...one, sources: [] }, part, "new");
    expect(to.map(({ id, sources }) => [id, sources])).toEqual([
      ["a", []],
      ["new", []],
    ]);
    expect(to[0]?.fields.differentFrom).toEqual(["new"]);
  });

  it("keeps an import until the last part that names it leaves", () => {
    const [part] = one.fields.combined ?? [];
    if (!part) throw new Error("nothing to undo");
    // Combined again after a backup came back with the dive that had left.
    const twice = { ...one, fields: { ...one.fields, combined: [part, { ...part }] } };
    const ids = (dive: StoredDive | undefined) => dive?.sources.map(({ id }) => id);
    const imports = part.sources;
    const [left, apart] = regroup([twice], separate(twice, part, "new"), 3);
    expect(ids(left)).toEqual(expect.arrayContaining(imports));
    expect(ids(apart)).toEqual([]);
    const [last] = left?.fields.combined ?? [];
    if (!left || !last) throw new Error("nothing left");
    const [, own] = regroup([left], separate(left, last), 4);
    expect(ids(own)).toEqual(imports);
  });

  it("can still be undone when it names as many other dives as fit", () => {
    const [part] = one.fields.combined ?? [];
    if (!part) throw new Error("nothing to undo");
    const differentFrom = Array.from({ length: 100 }, (_, index) => `dive-${index}`);
    const change = separate({ ...one, fields: { ...one.fields, differentFrom } }, part);
    expect(regroupSchema.safeParse(change).success).toBe(true);
    const named = change.to[0]?.fields.differentFrom;
    expect([named?.length, named?.[0], named?.at(-1)]).toEqual([100, "dive-1", "b"]);
  });

  it("keeps two parts with one id apart", () => {
    const older = dive("b", { notes: "Older" });
    const newer = dive("b", { notes: "Newer", rating: 5 });
    const first = dive("a", {});
    const [two] = regroup([first, older], combine(first, older), 2);
    if (!two) throw new Error("nothing left");
    const [three] = regroup([two, newer], combine(two, newer), 3);
    const [part, other] = three?.fields.combined ?? [];
    if (!three || !part || !other) throw new Error("nothing to undo");
    for (const [out, stays] of [
      [part, other],
      [other, part],
    ] as const) {
      const [left, apart] = regroup([three], separate(three, out), 4);
      expect(apart?.fields).toEqual(out.fields);
      expect(left?.fields.combined?.map(({ fields }) => fields)).toEqual([stays.fields]);
    }
  });

  it("isn't offered a dive that one of its parts was said not to be", () => {
    const other = dive("z", { date: DAY, maxDepthMeters: 30 });
    const again = (typed: Typed) => {
      const second = { ...watch, fields: { ...watch.fields, ...typed } };
      return apply(combine(dive("a", {}), second))[0] as StoredDive;
    };
    expect(pairs(again({}), other)).toEqual(["az"]);
    expect(pairs(again({ differentFrom: ["z"] }), other)).toEqual([]);
    const turnedDown = { ...other, fields: { ...other.fields, differentFrom: ["b"] } };
    expect(pairs(again({}), turnedDown)).toEqual([]);
  });
});
