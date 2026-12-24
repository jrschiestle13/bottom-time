import { describe, expect, it } from "vitest";
import type { Dive, DiveFields } from "./dive";
import {
  distanceKm,
  groupByPlace,
  knownSites,
  labelOf,
  middleOf,
  toPlaceOne,
  unplaced,
} from "./places";

const dive = (id: string, fields: DiveFields = {}) => ({ id, version: 1, ...fields }) as Dive;
const at = (longitude: number, latitude: number) => ({ longitude, latitude });
const shown = (dives: Dive[]) =>
  groupByPlace(dives).map(({ name, dives }) => [name, dives.map(({ id }) => id).join("")]);

describe("places", () => {
  it("puts every dive under one place, the latest dived first", () => {
    const dives = [
      dive("a", { place: "Bonaire", date: "2020" }),
      dive("b", { country: "Iceland", date: "2021" }),
      dive("c", { place: "Bonaire", date: "2022" }),
      dive("d"),
    ];
    expect(shown(dives)).toEqual([
      ["Bonaire", "ca"],
      ["Iceland", "b"],
      [undefined, "d"],
    ]);
  });

  it("files a dive that only has a position under the place it was at", () => {
    const dives = [
      dive("a", { place: "Bonaire", date: "2020", ...at(-68.29, 12.1) }),
      dive("b", { date: "2021", ...at(-68.28, 12.2) }),
      dive("c", { date: "2022", ...at(33.9, 27.8) }),
      dive("d", { date: "2023", siteName: "Reef", ...at(33.95, 27.7) }),
    ];
    expect(shown(dives)).toEqual([
      ["Reef", "dc"],
      ["Bonaire", "ba"],
    ]);
  });

  it("groups repeat dives at a site, and keeps neighbours apart", () => {
    const dives = [
      dive("a", { place: "Bonaire", siteName: "Salt Pier", date: "2020", ...at(-68.283, 12.0834) }),
      dive("b", { place: "Bonaire", siteName: "Salt Pier", date: "2021", ...at(-68.2831, 12.083) }),
      dive("c", { place: "Bonaire", date: "2022", ...at(-68.283, 12.0834) }),
      dive("d", { place: "Bonaire", siteName: "Hilma Hooker", date: "2023", ...at(-68.289, 12.1) }),
      dive("e", { place: "Bonaire", siteName: "Somewhere" }),
    ];
    const [place] = groupByPlace(dives);
    expect(place?.sites.map(({ name, dives }) => [name, dives.length])).toEqual([
      ["Hilma Hooker", 1],
      ["Salt Pier", 3],
    ]);
  });

  it("takes a site as the same whatever its capitals and accents", () => {
    const dives = [
      dive("a", { place: "Bonaire", siteName: "El Túnel", date: "2020", ...at(-68.283, 12.083) }),
      dive("b", { place: "Bonaire", siteName: "El tunel", date: "2021", ...at(-68.283, 12.083) }),
    ];
    expect(groupByPlace(dives)[0]?.sites).toHaveLength(1);
  });

  it("keeps places apart that share a name but not a country", () => {
    const dives = [
      dive("a", { place: "Santa Maria", country: "Portugal", date: "2020" }),
      dive("b", { place: "Santa Maria", country: "Cape Verde", date: "2021" }),
      dive("c", { place: "Santa Maria", country: "Portugal", date: "2022" }),
      dive("d", { place: "Bonaire", country: "Caribbean Netherlands", date: "2023" }),
      dive("e", { place: "Bonaire", date: "2024" }),
    ];
    const places = groupByPlace(dives);
    expect(shown(dives)).toEqual([
      ["Bonaire", "ed"],
      ["Santa Maria, Portugal", "ca"],
      ["Santa Maria, Cape Verde", "b"],
    ]);
    expect(new Set(places.map(({ key }) => key)).size).toBe(3);

    const alike = groupByPlace([...dives, dive("f", { place: "Santa Maria, Portugal" })]);
    expect(new Set(alike.map(({ key }) => key)).size).toBe(4);
    expect(alike.at(-1)?.name).toBe("Santa Maria, Portugal");
  });

  it("doesn't split a place because its country was written differently", () => {
    const dives = [
      dive("a", { place: "Koh Tao", country: "Thailand", date: "2020" }),
      dive("b", { place: "koh tao", country: "thailand", date: "2021" }),
      dive("c", { place: "Kona", country: "USA", date: "2022", ...at(-156, 19.6) }),
      dive("d", { place: "Kona", country: "United States", date: "2023", ...at(-156.1, 19.7) }),
    ];
    expect(shown(dives)).toEqual([
      ["Kona", "dc"],
      ["koh tao", "ba"],
    ]);
  });

  it("points to a dive, not to the sea between two of them", () => {
    const dives = [
      dive("a", { country: "United States", ...at(-156, 19.6) }),
      dive("b", { country: "United States", ...at(-80.4, 25.1) }),
      dive("c", { country: "United States", ...at(-82, 24.6) }),
    ];
    expect(groupByPlace(dives)[0]?.position).toEqual([-82, 24.6]);
  });

  it("knows that the world is round", () => {
    const [lon, lat] = middleOf([
      [179, -17],
      [-179, -17],
    ]) ?? [0, 0];
    expect(Math.abs(lon)).toBeCloseTo(180);
    expect(lat).toBeCloseTo(-17, 1);
    expect(distanceKm([179.9, 0], [-179.9, 0])).toBeCloseTo(22.2, 0);
    expect(middleOf([])).toBeUndefined();
  });
});

describe("unplaced", () => {
  const groups = (dives: Dive[]) =>
    unplaced(dives).map(({ dives, start }) => [dives.map(({ id }) => id).join(""), start?.from]);

  it("takes the dives at one site together, and starts where the site or its area is known", () => {
    const dives = [
      dive("a", { siteName: "Salt Pier", place: "Bonaire", date: "2020" }),
      dive("b", { siteName: "Salt Pier", place: "Bonaire", date: "2021", ...at(-68.28, 12.08) }),
      dive("c", { siteName: "Salt Pier", place: "Bonaire", date: "2022" }),
      dive("d", { siteName: "Karpata", place: "Bonaire", date: "2023" }),
      dive("e", { siteName: "Salt Pier", place: "Elsewhere", date: "2024" }),
    ];
    expect(groups(dives)).toEqual([
      ["e", undefined],
      ["d", "area"],
      ["ca", "site"],
    ]);
  });

  it("never lumps dives together that have no site name", () => {
    expect(groups([dive("a", { place: "Bonaire" }), dive("b", { place: "Bonaire" })])).toHaveLength(
      2,
    );
  });

  it("doesn't take the same name for the same site without knowing where", () => {
    const reef = { siteName: "House Reef" };
    expect(
      groups([
        dive("a", { ...reef, date: "2010" }),
        dive("b", { ...reef, date: "2020" }),
        dive("c", { ...reef, date: "2022", ...at(34, 27) }),
        dive("d", { ...reef, place: "Santa Maria", country: "Portugal", date: "2006" }),
        dive("e", { ...reef, place: "Santa Maria", country: "Cape Verde", date: "2005" }),
        dive("f", { ...reef, place: "santa maria", country: "portugal", date: "2004" }),
      ]),
    ).toEqual([
      ["b", undefined],
      ["a", undefined],
      ["df", undefined],
      ["e", undefined],
    ]);
  });

  it("doesn't guess between countries, or take a country for a place", () => {
    const reef = { siteName: "House Reef" };
    const santa = { ...reef, place: "Santa Maria" };
    expect(
      groups([
        dive("a", { ...reef, country: "Egypt", date: "2009" }),
        dive("b", { ...reef, country: "Egypt", date: "2015" }),
        dive("c", { ...reef, country: "Egypt", date: "2022", ...at(34, 27) }),
      ]),
    ).toEqual([
      ["b", "area"],
      ["a", "area"],
    ]);
    const twins = [
      dive("p", { ...santa, country: "Portugal", date: "2022", ...at(-25, 37) }),
      dive("v", { ...santa, country: "Cape Verde", date: "2021", ...at(-23, 17) }),
    ];
    const vague = dive("x", { ...santa, date: "2020" });
    expect(toPlaceOne("x", [...twins, vague])?.start?.from).not.toBe("site");
    expect(toPlaceOne("x", [...twins.slice(0, 1), vague])?.start?.from).toBe("site");
  });

  it("places one dive without the others", () => {
    const site = { siteName: "Salt Pier", place: "Bonaire" };
    const dives = [
      dive("a", { ...site, ...at(-68, 12) }),
      dive("b", { ...site, ...at(-68.1, 12) }),
      dive("c", site),
    ];
    expect(toPlaceOne("a", dives)).toMatchObject({
      dives: [{ id: "a" }],
      start: { position: [-68, 12], from: "dive" },
    });
    expect(toPlaceOne("c", dives)).toMatchObject({ dives: [{ id: "c" }], start: { from: "site" } });
    expect(toPlaceOne("z", dives)).toBeUndefined();
  });
});

describe("known sites", () => {
  const dives = [
    dive("a", { siteName: "Salt Pier", place: "Bonaire", date: "2020", ...at(-68.28, 12.08) }),
    dive("b", { siteName: "Salt Pier", place: "Bonaire", country: "Bonaire", date: "2022" }),
    dive("c", { siteName: "Pier 6", date: "2021" }),
    dive("d", { siteName: "Île Pié", date: "2019" }),
    dive("e", { place: "Pier town" }),
  ];

  it("finds a site by any word of its name, once, and prefers a dive that is on the map", () => {
    expect(knownSites(dives, " PIE")).toEqual([
      { siteName: "Salt Pier", place: "Bonaire", latitude: 12.08, longitude: -68.28 },
      { siteName: "Pier 6" },
      { siteName: "Île Pié" },
    ]);
  });

  it("gives no position that could be another site's", () => {
    const reefs = [
      dive("a", { siteName: "House Reef", country: "Egypt", date: "2022", ...at(34, 27) }),
      dive("b", { siteName: "House Reef", country: "Egypt", date: "2015" }),
    ];
    expect(knownSites(reefs, "house")).toEqual([{ siteName: "House Reef", country: "Egypt" }]);
    expect(knownSites(reefs.slice(0, 1), "house")[0]).toMatchObject({ latitude: 27 });
  });

  it("names each site once, and tells two of the same name apart", () => {
    const maria = { siteName: "House reef", place: "Santa Maria" };
    const found = knownSites(
      [
        dive("a", { ...maria, date: "2024" }),
        dive("b", { ...maria, date: "2023", ...at(-25, 37) }),
        dive("c", { ...maria, date: "2022", country: "Portugal" }),
        dive("d", { ...maria, siteName: "House Reef", date: "2021", country: "Cape Verde" }),
      ],
      "house",
    );
    expect(found.map((site) => labelOf(site, found))).toEqual([
      "House reef, Santa Maria",
      "House reef, Santa Maria, Portugal",
      "House Reef, Santa Maria, Cape Verde",
    ]);
    // It could be in either country.
    expect(found[0]).toEqual(maria);
    expect(labelOf(found[1] ?? {}, [])).toBe("House reef, Santa Maria");
  });

  it("stays quiet until there is enough to go on", () => {
    expect(knownSites(dives, "p")).toEqual([]);
    expect(knownSites(dives, "ier")).toEqual([]);
  });
});
