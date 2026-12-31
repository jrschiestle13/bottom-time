import { describe, expect, it } from "vitest";
import type { DiveFields } from "./dive";
import { readCredits } from "./photos";
import { commonsPage, licencePage, readOffers, shareSitePhoto } from "./site-photo";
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

describe("photos from Wikimedia Commons", () => {
  const page = (about: Record<string, string>, more = {}) => ({
    title: "File:Blue Hole.jpg",
    index: 1,
    imageinfo: [
      {
        url: "https://upload.wikimedia.org/a/Blue_Hole.jpg",
        thumburl: "https://upload.wikimedia.org/thumb/a/500px-Blue_Hole.jpg",
        width: 3000,
        extmetadata: Object.fromEntries(
          Object.entries(about).map(([name, value]) => [name, { value }]),
        ),
        ...more,
      },
    ],
  });
  const read = (...pages: unknown[]) => readOffers({ query: { pages } });

  it.each([
    ["cc-by-sa-4.0", "CC BY-SA 4.0", "https://creativecommons.org/licenses/by-sa/4.0/"],
    ["cc-by-sa-2.0-de", "CC BY-SA 2.0 DE", "https://creativecommons.org/licenses/by-sa/2.0/de/"],
    ["CC BY 3.0", "CC BY 3.0", "https://creativecommons.org/licenses/by/3.0/"],
    ["cc0", "CC0", "https://creativecommons.org/publicdomain/zero/1.0/"],
    ["pd", "Public domain", undefined],
  ])("reads the licence %s", (License, licence, link) => {
    const [found] = read(page({ License, Artist: "Ana" }));
    expect(found?.credit).toEqual({ title: "File:Blue Hole.jpg", by: "Ana", licence });
    expect(found && licencePage(found.credit)).toBe(link);
  });

  it("leaves out what may not be shown, or says no author", () => {
    for (const License of ["cc-by-nc-4.0", "cc-by-nd-4.0", "gfdl", ""]) {
      expect(read(page({ License, Artist: "Ana" }))).toEqual([]);
    }
    expect(read(page({ License: "cc0" }))).toEqual([]);
    expect(read(page({ License: "cc0", Artist: "A" }, { url: "https://example.com/a" }))).toEqual(
      [],
    );
    expect(() => readOffers({ error: { code: "ratelimited" } })).toThrow();
    for (const answer of [undefined, {}, { query: { pages: "no" } }, { query: { pages: [7] } }]) {
      expect(readOffers(answer)).toEqual([]);
    }
  });

  it("reads the author from the page's HTML", () => {
    const Artist = '<a href="//x" title="a>b">Ana &amp; Bo O&#x27;Neil</a>&nbsp;<b>&#214;st</b>';
    const [found] = read(page({ License: "cc0", Artist }));
    expect(found?.credit.by).toBe("Ana & Bo O'Neil Öst");
    const named = read(page({ License: "cc0", Artist, Attribution: "Ana / Commons" }));
    expect(named[0]?.credit.by).toBe("Ana / Commons");
  });

  it("can't be held up or broken by odd text", () => {
    expect(read(page({ License: "cc0", Artist: "<".repeat(100_000) }))).toEqual([]);
    expect(read(page({ License: "cc0", Artist: "Ana &#xd800;" }))).toEqual([]);
    expect(readCredits('{"a":{"title":"File:\\ud800","by":"Ana","licence":"CC0"}}').size).toBe(0);
    expect(readCredits('{"a":{"title":"File:🐠","by":"Ana","licence":"CC0"}}').size).toBe(1);
  });

  it("asks for a width that Commons has, and not more than there is", () => {
    const about = { License: "cc0", Artist: "Ana" };
    expect(read(page(about))[0]?.picture).toBe(
      "https://upload.wikimedia.org/thumb/a/1280px-Blue_Hole.jpg",
    );
    expect(read(page(about, { width: 900 }))[0]?.picture).toBe(
      "https://upload.wikimedia.org/a/Blue_Hole.jpg",
    );
  });

  it("takes the preview of a file that browsers can't open", () => {
    const about = { License: "cc0", Artist: "Ana &constructor;" };
    const url = "https://upload.wikimedia.org/a/Reef.tif";
    const thumburl = "https://upload.wikimedia.org/thumb/a/Reef.tif/lossy-page1-500px-Reef.tif.jpg";
    const [large] = read(page(about, { url, thumburl }));
    expect(large?.picture).toBe(thumburl.replace("500px", "1280px"));
    expect(large?.credit.by).toBe("Ana &constructor;");
    expect(read(page(about, { url, thumburl, width: 900 }))[0]?.picture).toBe(thumburl);
  });

  it("links to the page of the photo", () => {
    expect(commonsPage({ title: "File:Blue Hole? 1.jpg", by: "Ana", licence: "CC0" })).toBe(
      "https://commons.wikimedia.org/wiki/File:Blue_Hole%3F_1.jpg",
    );
  });
});
