import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { tableOf } from "../../tools/dive-sites-table";
import type { Dive } from "./dive";
import type { Unplaced } from "./places";
import {
  isAmong,
  isElsewhere,
  type KnownSite,
  labelsFor,
  positionIn,
  readSites,
  searchSites,
  sitesNear,
  whereabouts,
} from "./sites";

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
    record("Salt Pier", "Bonaire,\tNetherlands\n", [12.0836, -68.2836]),
    record("Molasses Reef", "Florida, United States of America", [25.0101, -80.3765]),
    record("Somewhere", "Egypt", [27, 34]),
    record("Diving the Cape/A Pinnacle", "Western Cape, South Africa", [-34.2, 18.5]),
    record("Sha‘ab Abū Nuhās", "Red Sea, Egypt", [27.58, 33.93]),
    record("L'Escala", "Girona, Spain", [42.1, 3.1]),
    record("Turtle Point", "Terengganu, Malaysia", [5.7, 103.0]),
    record("Turtle Point", "Terengganu, Malaysia", [4.3, 103.4]),
    record("East Bay;West Bay", "Bern, Switzerland", [47, 7]),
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

  it("takes several names in one apart, and drops the guide a name comes from", () => {
    expect(SITES.map(({ siteName }) => siteName)).toContain("A Pinnacle");
    expect(SITES.find(({ siteName }) => siteName === "East Bay")?.others).toEqual(["West Bay"]);
  });

  it("is not mistaken for a page that says it isn't there", () => {
    expect(() => readSites("<!doctype html>\n<title>Bottom Time</title>\n")).toThrow();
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
  it("says which other name it was found by", () => {
    const [gozo] = searchSites(SITES, "toqba", {});
    const label = (typed: string) => gozo && labelsFor([gozo], typed)[0];
    expect(label("toqba")).toBe("Blue Hole (It-Toqba ta' Għawdex), Gozo, Malta");
    expect(label("blue hole malta")).toBe("Blue Hole, Gozo, Malta");
  });

  it("minds no apostrophes", () => {
    for (const typed of ["shaab abu nuhas", "sha'ab abu", "sha ab", "SHA’AB"]) {
      expect(found(typed)).toEqual(["Sha‘ab Abū Nuhās, Egypt"]);
    }
    for (const typed of ["escala", "lescala", "l'escala"]) {
      expect(found(typed)).toEqual(["L'Escala, Spain"]);
    }
  });

  it("offers two sites of one name in one place, told apart by their position", () => {
    expect(labelsFor(searchSites(SITES, "turtle", {}), "turtle")).toEqual([
      "Turtle Point, Terengganu, Malaysia, 4.30, 103.40",
      "Turtle Point, Terengganu, Malaysia, 5.70, 103.00",
    ]);
  });

  it("says at least the position of a site that has nothing else", () => {
    const bare = readSites(tableOf([record("8 Fathom Rock", "", [24.69945, -83])]));
    expect(labelsFor(bare, "fathom")).toEqual(["8 Fathom Rock, 24.70, -83.00"]);
  });

  it("knows a place that is in another country", () => {
    const site = { siteName: "SS Thistlegorm", country: "Egypt" };
    expect(isElsewhere("Bonaire", site, SITES)).toBe(true);
    expect(isElsewhere("Malaysia", site, SITES)).toBe(true);
    expect(isElsewhere("South Sinai", site, SITES)).toBe(false);
    expect(isElsewhere("Somewhere nobody mapped", site, SITES)).toBe(false);
  });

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

describe("where the site of a dive is", () => {
  const dive = (fields: object) =>
    ({ id: "a", version: 1, stored: {}, ...fields }) as unknown as Dive;
  const known = (siteName: string, start?: Unplaced["start"], country?: string) => {
    const dives = [dive({ siteName, ...(country && { country }) })];
    const found = whereabouts(SITES, { name: siteName, place: undefined, dives, start });
    return found.map((site) => site.country);
  };

  it("is looked up by its name, not far from where the area is", () => {
    expect(known("Blue Hole")).toHaveLength(3);
    expect(known("Blue Hole", { position: [14.3, 35.9], from: "area" })).toEqual(["Malta"]);
  });

  it("is in the country that the dive names, if the database calls it the same", () => {
    expect(known("Blue Hole", undefined, "egypt")).toEqual(["Egypt"]);
    expect(known("Blue Hole", undefined, "Ägypten")).toHaveLength(3);
    expect(known("Molasses Reef", undefined, "United States")).toHaveLength(1);
    expect(known("Molasses Reef", undefined, "Egypt")).toEqual([]);
  });

  it("isn't looked up when a dive says where it is", () => {
    expect(known("Blue Hole", { position: [14.3, 35.9], from: "site" })).toEqual([]);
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

describe("the wrecks from NOAA", () => {
  const wrecks = readSites(readFileSync("data/noaa-wrecks/wrecks.tsv", "utf8"));
  const sites = readSites(readFileSync("data/dive-sites/sites.tsv", "utf8"));

  it("are as many as their description says, each with where it is", () => {
    const about = readFileSync("data/noaa-wrecks/README.md", "utf8");
    expect(about).toContain(` ${wrecks.length} wrecks `);
    for (const { siteName, place, country, latitude, longitude } of wrecks) {
      expect(siteName).not.toBe("");
      // The territories count as countries, as in a dive from SSI.
      const isTerritory = country === "Puerto Rico" || country === "U.S. Virgin Islands";
      expect(isTerritory || (country === "United States" && place)).toBeTruthy();
      expect(latitude).toBeGreaterThan(17);
      expect(latitude).toBeLessThan(72);
      expect(longitude).toBeGreaterThan(-180);
      expect(longitude).toBeLessThan(-64);
    }
  });

  it("come up next to the dive sites, once each", () => {
    const labels = (typed: string) => {
      const found = searchSites([...sites, ...wrecks], typed, {});
      return labelsFor(found, typed);
    };
    expect(labels("andrea doria")).toEqual(["Andrea Doria, Massachusetts, United States"]);
    expect(labels("sugar boat")).toEqual(["Thames (Sugar Boat), Connecticut, United States"]);
    expect(labels("u-352")).toHaveLength(1);
    const papoose = searchSites(wrecks, "papoose", {})[0];
    expect(sitesNear([...sites, ...wrecks], positionIn(papoose as KnownSite))).toEqual([papoose]);
  });
});
