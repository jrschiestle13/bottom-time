import { describe, expect, it } from "vitest";
import type { DiveFields } from "./dive";
import { commonsPage, isSameSite, licencePage, readOffers } from "./site-photo";
import { toDive } from "./source";

const dive = (id: string, fields: DiveFields) => toDive({ id, version: 1, fields, sources: [] });

describe("dives at one site", () => {
  const reef = dive("a", { siteName: "House Reef", place: "Dahab" });

  it("have its name and are close together, or in the same place", () => {
    expect(isSameSite(reef, dive("b", { siteName: "house reef", place: "DAHAB" }))).toBe(true);
    expect(isSameSite(reef, dive("b", { siteName: "House Reef", place: "Alor" }))).toBe(false);
    expect(isSameSite(reef, dive("b", { siteName: "House Reef" }))).toBe(false);
    expect(isSameSite(reef, dive("b", { siteName: "Canyon", place: "Dahab" }))).toBe(false);
    const at = (id: string, latitude: number) =>
      dive(id, { siteName: "House Reef", place: "Dahab", latitude, longitude: 34.5 });
    expect(isSameSite(at("a", 28.5), at("b", 28.505))).toBe(true);
    expect(isSameSite(at("a", 28.5), at("b", 28.6))).toBe(false);
  });

  it("aren't guessed when the site isn't recorded", () => {
    const unnamed = dive("a", { place: "Dahab" });
    expect(isSameSite(unnamed, dive("b", { place: "Dahab" }))).toBe(false);
    expect(isSameSite(unnamed, unnamed)).toBe(true);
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
    for (const answer of [undefined, {}, { query: { pages: "no" } }, { query: { pages: [7] } }]) {
      expect(readOffers(answer)).toEqual([]);
    }
  });

  it("reads the author from the page's HTML", () => {
    const Artist = '<a href="//x" title="a>b">Ana &amp; Bo</a>&nbsp;<b>&#214;st</b>';
    const [found] = read(page({ License: "cc0", Artist: Artist.replace('title="a>b"', "") }));
    expect(found?.credit.by).toBe("Ana & Bo Öst");
    const named = read(page({ License: "cc0", Artist, Attribution: "Ana / Commons" }));
    expect(named[0]?.credit.by).toBe("Ana / Commons");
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

  it("links to the page of the photo", () => {
    expect(commonsPage({ title: "File:Blue Hole? 1.jpg", by: "Ana", licence: "CC0" })).toBe(
      "https://commons.wikimedia.org/wiki/File:Blue_Hole%3F_1.jpg",
    );
  });
});
