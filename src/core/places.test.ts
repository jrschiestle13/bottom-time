import { describe, expect, it } from "vitest";
import type { Dive, DiveFields } from "./dive";
import { distanceKm, groupByPlace, middleOf } from "./places";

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
  });

  it("doesn't split a place because its country was written differently", () => {
    const dives = [
      dive("a", { place: "Koh Tao", country: "Thailand", date: "2020" }),
      dive("b", { place: "Koh Tao", country: "thailand", date: "2021" }),
      dive("c", { place: "Kona", country: "USA", date: "2022", ...at(-156, 19.6) }),
      dive("d", { place: "Kona", country: "United States", date: "2023", ...at(-156.1, 19.7) }),
    ];
    expect(shown(dives)).toEqual([
      ["Kona", "dc"],
      ["Koh Tao", "ba"],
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
