import { describe, expect, it } from "vitest";
import type { DiveFields } from "./dive";
import { readCredits } from "./photos";
import { commonsPage, licencePage, shareSitePhoto } from "./site-photo";
import { toDive } from "./source";

const dive = (id: string, fields: DiveFields) => toDive({ id, version: 1, fields, sources: [] });

describe("dives at one site", () => {
  const reef = dive("a", { siteName: "House Reef", place: "Dahab" });

  it("have its name and are close together, or in the same place", () => {
    expect(shareSitePhoto(reef, dive("b", { siteName: "house reef", place: "DAHAB" }))).toBe(true);
    expect(shareSitePhoto(reef, dive("b", { siteName: "House Reef", place: "Alor" }))).toBe(false);
    expect(shareSitePhoto(reef, dive("b", { siteName: "House Reef" }))).toBe(false);
    expect(shareSitePhoto(reef, dive("b", { siteName: "Canyon", place: "Dahab" }))).toBe(false);
    const at = (id: string, latitude: number) =>
      dive(id, { siteName: "House Reef", place: "Dahab", latitude, longitude: 34.5 });
    expect(shareSitePhoto(at("a", 28.5), at("b", 28.505))).toBe(true);
    expect(shareSitePhoto(at("a", 28.5), at("b", 28.6))).toBe(false);
  });

  it("aren't told by their country, unless it differs", () => {
    const inEgypt = (id: string) => dive(id, { siteName: "House Reef", country: "Egypt" });
    expect(shareSitePhoto(inEgypt("a"), inEgypt("b"))).toBe(false);
    const cruz = (id: string, country?: string) =>
      dive(id, { siteName: "House Reef", place: "Santa Cruz", country });
    expect(shareSitePhoto(cruz("a", "Ecuador"), cruz("b", "Philippines"))).toBe(false);
    expect(shareSitePhoto(cruz("a", "Ecuador"), cruz("b"))).toBe(true);
  });

  it("aren't guessed when the site isn't recorded", () => {
    const unnamed = dive("a", { place: "Dahab" });
    expect(shareSitePhoto(unnamed, dive("b", { place: "Dahab" }))).toBe(false);
    expect(shareSitePhoto(unnamed, unnamed)).toBe(true);
  });
});

describe("the credit of a photo from Wikimedia Commons", () => {
  const credit = (licence: string) => ({ title: "File:Blue Hole? 1.jpg", by: "Ana", licence });

  it.each([
    ["CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"],
    ["CC BY-SA 2.0 DE", "https://creativecommons.org/licenses/by-sa/2.0/de/"],
    ["CC BY 3.0", "https://creativecommons.org/licenses/by/3.0/"],
    ["CC0", "https://creativecommons.org/publicdomain/zero/1.0/"],
    ["Public domain", undefined],
  ])("links to the licence %s", (licence, link) => {
    expect(licencePage(credit(licence))).toBe(link);
  });

  it("links to the page of the photo", () => {
    expect(commonsPage(credit("CC0"))).toBe(
      "https://commons.wikimedia.org/wiki/File:Blue_Hole%3F_1.jpg",
    );
  });

  it("can't be broken by odd text", () => {
    expect(readCredits('{"a":{"title":"File:\\ud800","by":"Ana","licence":"CC0"}}').size).toBe(0);
    expect(readCredits('{"a":{"title":"File:🐠","by":"Ana","licence":"CC0"}}').size).toBe(1);
  });
});
