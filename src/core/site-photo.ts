import type { Dive } from "./dive";
import { plain } from "./logbook";
import { object as asObject } from "./loose";
import { type Credit, creditSchema, type Photo } from "./photos";
import { distanceKm, idsOf, positionOf } from "./places";

/**
 * Two positions given for a site of one name can be this far apart. That is more than on the map (`SAME_SITE_KM`), as one
 * may be from the boat and one picked by hand. Another "House Reef" is usually further.
 */
const NEAR_KM = 1;

/** Whether a photo of the site of one dive also shows that of another, as far as can be told. */
export function shareSitePhoto(a: Dive, b: Dive): boolean {
  if (a.id === b.id) return true;
  const isSame = (one?: string, other?: string) =>
    one !== undefined && other !== undefined && plain(one) === plain(other);
  if (!isSame(a.siteName, b.siteName)) return false;
  const [here, there] = [positionOf(a), positionOf(b)];
  if (here && there) return distanceKm(here, there) < NEAR_KM;
  // A country alone isn't enough, since it can have many a "House Reef".
  const isElsewhere = a.country && b.country && !isSame(a.country, b.country);
  return !isElsewhere && isSame(a.place, b.place);
}

/** The reference photos chosen for the site of a dive, on this dive or another one there. The newest choice is last. */
export function referencesFor(dive: Dive, dives: Dive[], photos: Photo[]): Photo[] {
  const references = photos.filter(({ credit }) => credit);
  if (references.length === 0) return [];
  const ids = new Set(dives.filter((other) => shareSitePhoto(dive, other)).flatMap(idsOf));
  return references.filter((photo) => ids.has(photo.dive));
}

/** What a photo is called there. */
export const nameOf = ({ title }: Credit) => title.slice("File:".length).replace(/\.\w+$/, "");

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

const object = (value: unknown) => asObject(value) ?? {};

/** Reads its answer. Photos that say no author, or no licence that allows showing them here, are left out. */
export function readOffers(answer: unknown): Offer[] {
  const { query, error } = object(answer);
  // Such as that it is asked too much. It says that with a status of 200.
  if (error) throw new Error("Commons refused.");
  const { pages } = object(query);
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
      // A TIFF file is one that browsers can't open, but its previews are JPEG files.
      const whole = /\.(jpe?g|png|webp|gif)$/i.test(url) ? url : preview;
      const picture = isLarge
        ? preview.replace(new RegExp(`([/-])${PREVIEW}px-`), `$1${KEPT}px-`)
        : whole;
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

const NAMED = new Map([
  ["amp", "&"],
  ["lt", "<"],
  ["gt", ">"],
  ["quot", '"'],
  ["nbsp", " "],
]);

/** The words of a piece of HTML. It is only ever shown as text. */
function plainText(html: unknown): string {
  // One that is much too long is no name, and would take long to read.
  if (typeof html !== "string" || html.length > 4000) return "";
  return (
    html
      .replace(/<style.*?<\/style>/gs, "")
      // What is in quotes can hold a ">" too.
      .replace(/<(?:"[^"]*"|'[^']*'|[^>"'])*>/g, " ")
      .replace(/<[^>]*>/g, " ")
      .replace(/&(?:#(\d{1,6}|x[\da-f]{1,5})|(\w+));/gi, (whole, code, name) =>
        code ? String.fromCodePoint(Number(code.replace(/^x/i, "0x"))) : (NAMED.get(name) ?? whole),
      )
      .replace(/\s+/g, " ")
      .trim()
  );
}
