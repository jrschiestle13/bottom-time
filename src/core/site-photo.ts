import type { Dive } from "./dive";
import { plain } from "./logbook";
import type { Credit, Photo } from "./photos";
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
