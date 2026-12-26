import { describe, expect, it } from "vitest";
import type { Dive, DiveFields } from "./dive";
import {
  accept,
  forgetPlace,
  keepApart,
  othersByDistance,
  type PlaceGroup,
  placeGroupsSchema,
  placeNamer,
  restoreGroups,
  savePlace,
  suggestionsOf,
} from "./place-groups";
import { groupByPlace } from "./places";

const dive = (id: string, fields: DiveFields = {}): Dive => ({
  id,
  version: 1,
  ...fields,
  stored: { id, version: 1, fields, sources: [] },
});
const at = (longitude: number, latitude: number) => ({ longitude, latitude });
const shown = (dives: Dive[], groups: PlaceGroup[]) =>
  groupByPlace(dives, groups).map(({ name, dives }) => [name, dives.map(({ id }) => id).join("")]);

// Two islands of Malta 25 km apart, and the country alone.
const MALTA = [
  dive("a", { place: "Għawdex", country: "Malta", date: "2020-05-01", ...at(14.25, 36.05) }),
  dive("b", { country: "Malta", date: "2020-05-02" }),
  dive("c", { place: "Comino", country: "Malta", date: "2021-06-01", ...at(14.33, 36.01) }),
];
const ICELAND = dive("i", {
  place: "Silfra",
  country: "Iceland",
  date: "2022-01-01",
  ...at(-21, 64),
});
const DIVES = [...MALTA, ICELAND];

/** Names a place made of those that are shown under these names. */
const named = (dives: Dive[], groups: PlaceGroup[], name: string, of: string[], id = "one") => {
  const parts = groupByPlace(dives, groups)
    .filter((place) => of.includes(String(place.name)))
    .flatMap((place) => place.parts);
  return savePlace(groups, { id, name, parts }, dives);
};
const GOZO = named(DIVES, [], "Gozo", ["Għawdex", "Malta"]);

describe("places with names of the diver's own", () => {
  it("lists several recorded places as one, and changes no dive", () => {
    const before = JSON.stringify(DIVES);
    expect(shown(DIVES, GOZO)).toEqual([
      ["Silfra", "i"],
      ["Comino", "c"],
      ["Gozo", "ba"],
    ]);
    expect(JSON.stringify(DIVES)).toBe(before);
    expect(placeGroupsSchema.parse(GOZO)).toEqual(GOZO);
    expect(shown(DIVES, forgetPlace(GOZO, "one"))).toEqual(shown(DIVES, []));
  });

  it("takes in later dives with the same recorded place, however it is written", () => {
    const later = dive("d", { place: "GĦAWDEX", date: "2023" });
    expect(shown([...DIVES, later], GOZO)).toContainEqual(["Gozo", "dba"]);
    const other = dive("e", { place: "Għawdex", country: "Egypt", date: "2024" });
    expect(shown([...DIVES, other], GOZO)).toContainEqual(["Gozo", "ba"]);
  });

  it("follows a dive whose place is corrected", () => {
    const moved = DIVES.map((one) =>
      one.id === "a" ? { ...one, place: "Silfra", country: "Iceland" } : one,
    );
    expect(shown(moved, GOZO)).toContainEqual(["Gozo", "b"]);
  });

  it("keeps two places of the same name in different countries apart", () => {
    const dives = [
      dive("p", { place: "Santa Maria", country: "Portugal", date: "2020" }),
      dive("v", { place: "Santa Maria", country: "Cape Verde", date: "2021" }),
    ];
    const groups = named(dives, [], "Azores", ["Santa Maria, Portugal"]);
    expect(shown(dives, groups)).toEqual([
      ["Santa Maria, Cape Verde", "v"],
      ["Azores", "p"],
    ]);
  });

  it("names a place that only has positions, and those that join it", () => {
    const watch = [
      dive("x", { date: "2020", ...at(33.9, 27.8) }),
      dive("y", { date: "2021", ...at(33.8, 27.7) }),
    ];
    const id = groupByPlace(watch)[0]?.key;
    const parts = groupByPlace(watch).flatMap((place) => place.parts);
    expect(id).toBe("near y");
    const groups = savePlace([], { id: "sea", name: "Red Sea", parts }, watch);
    const later = dive("z", { date: "2022", ...at(33.85, 27.75) });
    // A dive nearby that says where it was doesn't take them away.
    const said = dive("s", { date: "2023", place: "Hurghada", ...at(33.86, 27.76) });
    expect(shown([...watch, later], groups)).toEqual([["Red Sea", "zyx"]]);
    expect(shown([...watch, said], groups)).toEqual([
      ["Hurghada", "s"],
      ["Red Sea", "yx"],
    ]);
  });

  it("combines two that have names already, and takes one out again", () => {
    const both = named(
      DIVES,
      named(DIVES, GOZO, "The lagoon", ["Comino"], "two"),
      "Malta's islands",
      ["Gozo", "The lagoon"],
    );
    expect(both.map(({ id }) => id)).toEqual(["one"]);
    expect(shown(DIVES, both)).toContainEqual(["Malta's islands", "cba"]);
    const [place] = groupByPlace(DIVES, both).filter(({ group }) => group);
    const parts = place?.parts.filter(({ name }) => name !== "Comino") ?? [];
    const less = savePlace(both, { id: "one", name: "Gozo", parts }, DIVES);
    expect(shown(DIVES, less)).toEqual(shown(DIVES, GOZO));
    // Taken out on purpose.
    expect(suggestionsOf(DIVES, less)).toEqual([]);
  });

  it("remembers what it has of dives that aren't here now", () => {
    const some = DIVES.filter(({ id }) => id !== "a");
    const [place] = groupByPlace(some, GOZO).filter(({ group }) => group);
    const groups = savePlace(GOZO, { id: "one", name: "Gozo!", parts: place?.parts ?? [] }, some);
    expect(shown(DIVES, groups)).toContainEqual(["Gozo!", "ba"]);
  });

  it("names the place of each dive for the list and for searching", () => {
    const nameOf = placeNamer(DIVES, GOZO);
    expect(DIVES.map(nameOf)).toEqual(["Gozo", "Gozo", "Comino", "Silfra"]);
    expect(placeNamer(DIVES, [])(ICELAND)).toBe("Silfra");
  });

  it("offers the other places by how near they are", () => {
    const places = groupByPlace([...DIVES, dive("n")]);
    const from = places.find(({ name }) => name === "Għawdex");
    if (!from) throw new Error("not there");
    const others = othersByDistance(places, from);
    expect(others.map(({ place }) => place.name)).toEqual(["Comino", "Malta", "Silfra"]);
    expect(others[0]?.km).toBeCloseTo(8.5, 0);
  });
});

describe("suggestions", () => {
  const suggested = (dives: Dive[], groups: PlaceGroup[]) =>
    suggestionsOf(dives, groups).map(({ part, group, why }) => [
      part.dives.map(({ id }) => id).join(""),
      group.name,
      why,
    ]);

  it("takes what wasn't chosen for a no, and only asks about what is new", () => {
    expect(suggested(DIVES, GOZO)).toEqual([]);
    const near = dive("n", { place: "Xlendi", date: "2024-01-01", ...at(14.21, 36.03) });
    const far = dive("f", { place: "Sicily", date: "2024-01-01", ...at(15, 37.5) });
    const again = dive("g", {
      place: "Comino",
      country: "Malta",
      date: "2024-01-01",
      ...at(14.33, 36.01),
    });
    expect(suggested([...DIVES, near, far, again], GOZO)).toEqual([["n", "Gozo", "near"]]);
  });

  it("asks about dives from the same days, unless they were too far away", () => {
    const nameless = dive("n", { date: "2020-05-04" });
    const second = dive("m", { date: "2020-05-05" });
    const late = dive("l", { date: "2020-05-06" });
    const flight = dive("f", { place: "Oslo", date: "2020-05-03", ...at(10.7, 59.9) });
    const elsewhere = { ...DIVES[1], ...at(14.2, 36) } as Dive;
    const dives = [DIVES[0] as Dive, elsewhere, nameless, second, late, flight];
    const groups = named([DIVES[0] as Dive, elsewhere], [], "Gozo", ["Għawdex", "Malta"]);
    expect(suggested(dives, groups)).toEqual([
      ["m", "Gozo", "days"],
      ["n", "Gozo", "days"],
    ]);
  });

  it("doesn't take silence about a dive without a place for a no", () => {
    const dives = [...MALTA, dive("n", { date: "2020-05-02" })];
    expect(suggested(dives, named(dives, [], "Gozo", ["Għawdex", "Malta"]))).toEqual([
      ["n", "Gozo", "days"],
    ]);
  });

  it("still knows a dive that was combined into another", () => {
    const nameless = dive("m", { date: "2020-05-02" });
    const [suggestion] = suggestionsOf([...DIVES, nameless], GOZO);
    if (!suggestion) throw new Error("nothing suggested");
    const other = dive("k", { date: "2020-05-02" });
    const combined = [{ id: "m", fields: {}, sources: [], filled: [] }];
    other.stored = { ...other.stored, fields: { combined } };
    const dives = [...DIVES, other];
    expect(shown(dives, accept(GOZO, suggestion))).toContainEqual(["Gozo", "kba"]);
    expect(suggested(dives, keepApart(GOZO, suggestion))).toEqual([]);
  });

  it("only takes silence for a no when it is said what belongs together", () => {
    const near = dive("n", { place: "Xlendi", date: "2024-01-01", ...at(14.21, 36.03) });
    const dives = [...DIVES, near];
    const parts = groupByPlace(dives, GOZO).find(({ group }) => group)?.parts ?? [];
    const renamed = savePlace(GOZO, { id: "one", name: "Gozo!", parts }, dives);
    expect(suggested(dives, renamed)).toEqual([["n", "Gozo!", "near"]]);
  });

  it("still holds a no to a place that became part of another", () => {
    const dives = [...DIVES, dive("m", { date: "2020-05-02" })];
    const [suggestion] = suggestionsOf(dives, GOZO);
    if (!suggestion) throw new Error("nothing suggested");
    const all = named(
      dives,
      keepApart(GOZO, suggestion),
      "Malta's islands",
      ["Gozo", "Comino"],
      "new",
    );
    expect(all.map(({ id }) => id)).toEqual(["new"]);
    expect(suggested(dives, all)).toEqual([]);
  });

  it("still holds it if that place also had a dive that isn't here", () => {
    const [group] = GOZO;
    if (!group) throw new Error("no group");
    const dives = [...DIVES, dive("m", { date: "2020-05-02" })];
    const had = [{ ...group, dives: ["deleted"], apart: { places: [], dives: ["m"] } }];
    const all = named(dives, had, "Malta's islands", ["Gozo", "Comino"], "new");
    expect(all.map(({ id, dives }) => [id, dives])).toEqual([["new", ["deleted"]]]);
    expect(suggested(dives, all)).toEqual([]);
  });

  it("still holds an answer about a combined dive once that is split", () => {
    const parts = [dive("k", { date: "2020-05-02" }), dive("m", { date: "2020-05-02" })];
    const both = dive("k", { date: "2020-05-02" });
    const combined = [{ id: "m", fields: {}, sources: [], filled: [] }];
    both.stored = { ...both.stored, fields: { combined } };
    const [suggestion] = suggestionsOf([...DIVES, both], GOZO);
    if (!suggestion) throw new Error("nothing suggested");
    expect(shown([...DIVES, ...parts], accept(GOZO, suggestion))).toContainEqual(["Gozo", "mkba"]);
    expect(suggested([...DIVES, ...parts], keepApart(GOZO, suggestion))).toEqual([]);
  });

  it("remembers a dive that was taken out again", () => {
    const dives = [...DIVES, dive("m", { date: "2020-05-02" })];
    const [suggestion] = suggestionsOf(dives, GOZO);
    if (!suggestion) throw new Error("nothing suggested");
    const groups = accept(GOZO, suggestion);
    const place = groupByPlace(dives, groups).find(({ group }) => group);
    const parts = place?.parts.filter(({ recorded }) => recorded) ?? [];
    expect(suggested(dives, savePlace(groups, { id: "one", name: "Gozo", parts }, dives))).toEqual(
      [],
    );
  });

  it("keeps a dive apart, even when one closer to it joins later", () => {
    const far = dive("m", { date: "2020-05-02", ...at(14.25, 36.6) });
    const dives = [...DIVES, far];
    const [suggestion] = suggestionsOf(dives, GOZO);
    if (!suggestion) throw new Error("nothing suggested");
    const groups = keepApart(GOZO, suggestion);
    const between = dive("n", {
      place: "Għawdex",
      country: "Malta",
      date: "2023",
      ...at(14.25, 36.3),
    });
    expect(shown([...dives, between], GOZO)).toContainEqual(["Gozo", "nmba"]);
    expect(shown([...dives, between], groups)).toContainEqual(["Gozo", "nba"]);
  });

  it("adds them, or never asks again", () => {
    const near = dive("n", { place: "Xlendi", date: "2024-01-01", ...at(14.21, 36.03) });
    const nameless = dive("m", { date: "2020-05-02" });
    const dives = [...DIVES, near, nameless];
    let groups = GOZO;
    for (const one of suggestionsOf(dives, groups)) groups = accept(groups, one);
    expect(shown(dives, groups)).toContainEqual(["Gozo", "nmba"]);
    expect(suggested(dives, groups)).toEqual([]);

    groups = GOZO;
    for (const one of suggestionsOf(dives, groups)) groups = keepApart(groups, one);
    expect(shown(dives, groups)).toEqual(shown(dives, GOZO));
    expect(suggested(dives, groups)).toEqual([]);
    const next = dive("o", { place: "Xlendi", date: "2025-01-01", ...at(14.21, 36.03) });
    expect(suggested([...dives, next], groups)).toEqual([]);
  });

  it("asks about one that is recorded under the name itself, unless it is somewhere else", () => {
    const said = dive("n", { place: "gozo", date: "2024" });
    const other = dive("o", { place: "Gozo", country: "Iceland", date: "2025", ...at(-21, 64) });
    expect(suggested([...DIVES, said], GOZO)).toEqual([["n", "Gozo", "name"]]);
    expect(suggested([...DIVES, other], GOZO)).toEqual([]);
  });

  it("chooses the nearer of two", () => {
    const groups = named(DIVES, GOZO, "The lagoon", ["Comino"], "two");
    const near = dive("n", { place: "Xlendi", ...at(14.21, 36.03) });
    expect(suggested([...DIVES, near], groups)).toEqual([["n", "Gozo", "near"]]);
  });
});

describe("restoring", () => {
  it("adds what isn't here, and leaves what is", () => {
    expect(restoreGroups([], GOZO)).toEqual(GOZO);
    expect(restoreGroups(GOZO, GOZO)).toEqual(GOZO);
    const mine = named(DIVES, [], "Mine", ["Għawdex"], "mine");
    const result = restoreGroups(mine, GOZO);
    expect(result[0]).toEqual(mine[0]);
    expect(shown(DIVES, result)).toEqual([
      ["Silfra", "i"],
      ["Comino", "c"],
      ["Gozo", "b"],
      ["Mine", "a"],
    ]);
  });

  it("adds to one of the same name, but not what was kept out of it", () => {
    const apart = { places: [], dives: [] };
    const again = named(DIVES, [], "gozo", ["Għawdex"], "new").map((one) => ({ ...one, apart }));
    const result = restoreGroups(again, GOZO);
    expect(result.map(({ id, name }) => [id, name])).toEqual([["new", "gozo"]]);
    expect(shown(DIVES, result)).toContainEqual(["gozo", "ba"]);

    const place = groupByPlace(DIVES, GOZO).find(({ group }) => group);
    const parts = place?.parts.filter(({ name }) => name === "Għawdex") ?? [];
    const less = savePlace(GOZO, { id: "one", name: "Gozo", parts }, DIVES);
    const other = GOZO.map((group) => ({ ...group, id: "two" }));
    expect(restoreGroups(less, other)).toEqual(less);
  });

  it("also adds what was said no to", () => {
    const [group] = GOZO;
    if (!group) throw new Error("no group");
    const apart = { places: [{ name: "Comino" }], dives: ["m"] };
    const [result] = restoreGroups([group], [{ ...group, id: "two", apart }]);
    expect(result).toMatchObject({ id: "one", places: group.places, apart: { dives: ["m"] } });
  });

  it("restores a file with one name in very many countries at once", () => {
    const [group] = GOZO;
    if (!group) throw new Error("no group");
    const many = (from: number): PlaceGroup => ({
      ...group,
      id: `g${from}`,
      name: `Place ${from}`,
      places: Array.from({ length: 500 }, (_, index) => ({
        name: "A",
        country: `${from + index}`,
      })),
    });
    const groups = Array.from({ length: 14 }, (_, index) => many(index * 500));
    const start = performance.now();
    expect(restoreGroups([], groups)).toHaveLength(14);
    expect(performance.now() - start).toBeLessThan(1000);
  });

  it("doesn't move a place that is here without its country", () => {
    const loose = (group: PlaceGroup): PlaceGroup => ({ ...group, places: [{ name: "Għawdex" }] });
    const mine = GOZO.map((group) => loose({ ...group, id: "mine", name: "Mine" }));
    expect(shown(DIVES, restoreGroups(mine, GOZO))).toContainEqual(["Mine", "a"]);
  });
});
