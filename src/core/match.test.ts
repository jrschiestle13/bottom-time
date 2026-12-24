import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { logbook } from "../../fixtures/logbook";
import type { DiveFields } from "./dive";
import { combine, likelyPairs, type Regroup, regroup, sameDay, separate } from "./match";
import { readFile } from "./read";
import { type SourceKind, type StoredDive, shownFields, type Typed } from "./source";

const dive = (id: string, imported: DiveFields, kind?: SourceKind, typed: Typed = {}) =>
  ({
    id,
    version: 1,
    fields: kind ? typed : { ...imported, ...typed },
    sources: kind ? [{ id: `${id}-source`, kind, key: id, fields: imported }] : [],
  }) satisfies StoredDive;

const pairs = (...dives: StoredDive[]) => likelyPairs(dives).map(([a, b]) => `${a.id}${b.id}`);
const DAY = "2026-03-12";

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

  it("goes by overlapping times", () => {
    const watch = dive("a", { date: DAY, entryTime: "10:05", durationSeconds: 2700 }, "suunto");
    const ssi = (entryTime: string) => dive("b", { date: DAY, entryTime }, "ssi");
    expect(pairs(watch, ssi("10:00"))).toEqual(["ab"]);
    expect(pairs(watch, ssi("10:49"))).toEqual(["ab"]);
    expect(pairs(watch, ssi("11:30"))).toEqual([]);
  });

  it("goes by depth and dive time when there is no time, or the clock was wrong", () => {
    const watch = dive(
      "a",
      { date: DAY, entryTime: "10:05", durationSeconds: 2700, maxDepthMeters: 30 },
      "suunto",
    );
    expect(pairs(watch, dive("b", { date: DAY, maxDepthMeters: 29 }))).toEqual(["ab"]);
    expect(pairs(watch, dive("b", { date: DAY, maxDepthMeters: 18 }))).toEqual([]);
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
});
