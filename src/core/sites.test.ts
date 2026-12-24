import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tableOf } from "../../tools/dive-sites-table";
import { isAmong, readSites, searchSites, sitesNear } from "./sites";

const record = (
  name: string,
  where: string,
  [latitude, longitude]: number[],
  others?: string[],
) => ({
  geometry: { coordinates: [longitude ?? 0, latitude ?? 0] },
  properties: { name, location: { name: where }, ...(others && { other_names: others }) },
});
const SITES = readSites(
  tableOf([
    record("Blue Hole", "South Sinai, Egypt", [28.5722, 34.5372]),
    record("Blue Hole", "Gozo, Malta", [36.0513, 14.1892], ["It-Toqba ta' Għawdex"]),
    record("Blue Hole", "Gozo, Malta", [36.0514, 14.1893]),
    record("The Blue Hole Wall", "Belize, Belize", [17.3158, -87.5347]),
    record("SS Thistlegorm\t(wreck)", "South Sinai, Egypt", [27.8140921, 33.920048]),
    record("Salt Pier", "Bonaire, Netherlands", [12.0836, -68.2836]),
    record("Molasses Reef", "Florida, United States of America", [25.0101, -80.3765]),
    record("Somewhere", "Egypt", [27, 34]),
  ]),
);
const found = (typed: string, dive = {}) =>
  searchSites(SITES, typed, dive).map(({ siteName, country }) => `${siteName}, ${country}`);

describe("the table of sites", () => {
  it("keeps the country apart from the place, as divers write them", () => {
    const where = (name: string) => {
      const { place, country } = SITES.find(({ siteName }) => siteName === name) ?? {};
      return [place, country];
    };
    expect(where("Salt Pier")).toEqual(["Bonaire", "Caribbean Netherlands"]);
    expect(where("Molasses Reef")).toEqual(["Florida", "United States"]);
    expect(where("Somewhere")).toEqual([undefined, "Egypt"]);
  });

  it("holds every site in the file that comes with the app", () => {
    const sites = readSites(readFileSync("data/dive-sites/sites.tsv", "utf8"));
    expect(sites.length).toBeGreaterThan(4000);
    for (const { siteName, latitude, longitude } of sites) {
      expect(siteName).not.toBe("");
      expect(Math.abs(latitude)).toBeLessThanOrEqual(90);
      expect(Math.abs(longitude)).toBeLessThanOrEqual(180);
    }
  });
});

describe("searching for a site", () => {
  it("finds it by any word of its name, and tells apart by the place", () => {
    expect(found("thistle")).toEqual(["SS Thistlegorm (wreck), Egypt"]);
    expect(found("blue hole malta")).toEqual(["Blue Hole, Malta"]);
    expect(found("toqba")).toEqual(["Blue Hole, Malta"]);
    expect(found("egypt")).toEqual([]);
    expect(found("b")).toEqual([]);
    expect(found("  ")).toEqual([]);
  });

  it("puts what fits the rest of the dive first", () => {
    expect(found("blue hole")[2]).toBe("The Blue Hole Wall, Belize");
    expect(found("blue hole", { country: "malta" })[0]).toBe("Blue Hole, Malta");
    expect(found("blue hole", { latitude: 17.3, longitude: -87.5 })[0]).toBe(
      "The Blue Hole Wall, Belize",
    );
  });
});

describe("sites near a dive", () => {
  it("finds those within a kilometre, each name once", () => {
    const names = sitesNear(SITES, [14.19, 36.052]).map(({ siteName }) => siteName);
    expect(names).toEqual(["Blue Hole"]);
    expect(sitesNear(SITES, [0, 0])).toEqual([]);
  });

  it("knows a site that was dived before, if that says where it is", () => {
    const [pier] = searchSites(SITES, "salt pier", {});
    if (!pier) throw new Error("Not found");
    expect(isAmong(pier, [{ siteName: "SALT PIER", latitude: 12.084, longitude: -68.283 }])).toBe(
      true,
    );
    expect(isAmong(pier, [{ siteName: "Salt Pier" }])).toBe(false);
  });
});
