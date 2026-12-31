import type { Dive } from "./dive";
import { placeOf, plain } from "./logbook";
import { type Credit, creditSchema, type Photo } from "./photos";
import { distanceKm, idsOf, positionOf } from "./places";

/** Two positions given for a site of one name can be this far apart. Another "House Reef" is usually further. */
const NEAR_KM = 1;

/** Whether two dives were at one site, as far as can be told. */
export function isSameSite(a: Dive, b: Dive): boolean {
  if (a.id === b.id) return true;
  if (!a.siteName || !b.siteName || plain(a.siteName) !== plain(b.siteName)) return false;
  const [here, there] = [positionOf(a), positionOf(b)];
  if (here && there) return distanceKm(here, there) < NEAR_KM;
  const [place, other] = [placeOf(a), placeOf(b)];
  return place !== undefined && other !== undefined && plain(place) === plain(other);
}

/** The reference photos chosen for the site of a dive, on this dive or another one there. The newest choice is last. */
export function referencesFor(dive: Dive, dives: Dive[], photos: Photo[]): Photo[] {
  const references = photos.filter(({ credit }) => credit);
  if (references.length === 0) return [];
  const ids = new Set(dives.filter((other) => isSameSite(dive, other)).flatMap(idsOf));
  return references.filter((photo) => ids.has(photo.dive));
}

/** Where a photo is shown at Wikimedia Commons, with everything about it. */
export const commonsPage = ({ title }: Credit) =>
  `https://commons.wikimedia.org/wiki/${encodeURIComponent(title.replaceAll(" ", "_")).replaceAll("%3A", ":")}`;

/** The text of a licence. */
export function licencePage({ licence }: Credit): string | undefined {
  if (licence === "Public domain") return undefined;
  if (licence === "CC0") return "https://creativecommons.org/publicdomain/zero/1.0/";
  const [, kind = "", version, country] = licence.split(" ");
  const parts = [kind, version, country].filter(Boolean).join("/").toLowerCase();
  return `https://creativecommons.org/licenses/${parts}/`;
}

/** A photo that Wikimedia Commons has. */
export interface Offer {
  credit: Credit;
  /** Small, for choosing. */
  preview: string;
  /** Large enough to keep. */
  picture: string;
}

/** It makes pictures only at a few widths. These are the two that fit, in pixels. */
const [PREVIEW, KEPT] = [500, 1280];

/** What to ask Commons for photos of something. */
export const commonsSearch = (query: string) =>
  `https://commons.wikimedia.org/w/api.php?${new URLSearchParams({
    action: "query",
    format: "json",
    formatversion: "2",
    // Any website may ask, as nobody in particular.
    origin: "*",
    generator: "search",
    gsrsearch: `filetype:bitmap ${query}`,
    gsrnamespace: "6",
    gsrlimit: "24",
    prop: "imageinfo",
    iiprop: "url|size|mime|extmetadata",
    iiurlwidth: String(PREVIEW),
    iiextmetadatafilter: "License|LicenseShortName|Artist|Attribution",
    iiextmetadatalanguage: "en",
  })}`;

type Loose = Record<string, unknown>;
const object = (value: unknown): Loose =>
  typeof value === "object" && value !== null ? (value as Loose) : {};

/** Reads its answer. Photos that say no author, or no licence that allows showing them here, are left out. */
export function readOffers(answer: unknown): Offer[] {
  const { pages } = object(object(answer).query);
  if (!Array.isArray(pages)) return [];
  return pages
    .map(object)
    .toSorted((a, b) => Number(a.index) - Number(b.index))
    .flatMap(({ title, imageinfo }): Offer[] => {
      const info = object(Array.isArray(imageinfo) ? imageinfo[0] : undefined);
      const about = object(info.extmetadata);
      const said = (name: string) => plainText(object(about[name]).value);
      const credit = creditSchema.safeParse({
        title,
        by: said("Attribution") || said("Artist"),
        licence: licenceOf(said("License")) ?? licenceOf(said("LicenseShortName")),
      });
      const { url, thumburl: preview, width } = info;
      if (!credit.success || !isPicture(url) || !isPicture(preview)) return [];
      // A smaller one has no larger copy than itself.
      const isLarge = typeof width === "number" && width > KEPT;
      const picture = isLarge ? preview.replace(`/${PREVIEW}px-`, `/${KEPT}px-`) : url;
      return [{ credit: credit.data, preview, picture }];
    });
}

const isPicture = (url: unknown): url is string =>
  typeof url === "string" && url.startsWith("https://upload.wikimedia.org/");

/** Such as "CC BY-SA 4.0" for "cc-by-sa-4.0", or for itself. Not those that forbid changes, which making it smaller is. */
function licenceOf(code: string): string | undefined {
  if (/^pd\b|^public domain/i.test(code)) return "Public domain";
  if (/^cc[- ]?(0|zero)/i.test(code)) return "CC0";
  const [, kind, version, country] =
    /^cc[- ](by(?:-sa)?)[- ](\d\.\d)(?:[- ]([a-z]{2}))?$/i.exec(code) ?? [];
  if (!kind) return undefined;
  return ["CC", kind, version, country].filter(Boolean).join(" ").toUpperCase();
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', nbsp: " " };

/** The words of a piece of HTML. It is only ever shown as text. */
function plainText(html: unknown): string {
  if (typeof html !== "string") return "";
  return html
    .replace(/<style.*?<\/style>/gs, "")
    .replace(/<[^>]*>/g, " ")
    .replace(/&(?:#(\d{1,6})|(\w+));/g, (whole, code, name) =>
      code ? String.fromCodePoint(Number(code)) : (NAMED[name] ?? whole),
    )
    .replace(/\s+/g, " ")
    .trim();
}
