import { z } from "zod";
import type { Dive } from "./dive";
import { idsOf } from "./places";
import { idSchema } from "./source";

/** The time a camera wrote down, by its own clock, or as it was corrected to the clock at the dive site. */
const takenSchema = z.iso.datetime({ local: true, precision: 0 }).regex(/\d$/);

/** Without halves of characters, which can't be part of an address. */
const wholeText = z.string().regex(/^\P{Surrogate}*$/u);

/** Whose photo it is, for one from Wikimedia Commons that shows a dive site. Always shown with it. */
export const creditSchema = z.strictObject({
  /** Its page there, such as `File:Blue Hole.jpg`. */
  title: wholeText.max(300).startsWith("File:"),
  by: wholeText.min(1).max(500),
  licence: z.string().regex(/^(Public domain|CC0|CC BY(-SA)? \d\.\d( [A-Z]{2})?)$/),
});
export type Credit = z.infer<typeof creditSchema>;

/** The names of animals in a photo, as the dive has them. There they can be of any length and number too. */
export const animalNamesSchema = z.array(z.string().trim().min(1));

const photoSchema = z.strictObject({
  id: idSchema,
  /** The dive it was added to, which can be part of another by now. */
  dive: idSchema,
  /** Of the large picture, in pixels. */
  width: z.number().int().min(1).max(10_000),
  height: z.number().int().min(1).max(10_000),
  takenAt: takenSchema.optional(),
  /** Only for a reference photo, which isn't the diver's own. */
  credit: creditSchema.optional(),
  /** What the diver says is in it. Only counts for animals that its dive has too: see `animalsOn`. */
  animals: animalNamesSchema.optional(),
  /** The animals, by `animalKey`, whose main picture it is. At most one photo is for each. */
  favouriteOf: animalNamesSchema.optional(),
});

/** What is known of a photo. The pictures are apart. */
export type Photo = z.infer<typeof photoSchema>;

/** The longest side of the pictures, in pixels. */
export const SIDES = { large: 2048, small: 640 } as const;
export type PhotoSize = keyof typeof SIDES;

/** Both pictures of one photo together. Several times what they usually have. */
export const MOST_PHOTO_BYTES = 5_000_000;

const headSchema = photoSchema.omit({ id: true }).extend({ small: z.number().int().min(1) });
/** The names of a dive's animals can be in it twice, as `animals` and as `favouriteOf`. A whole dive has at most half of this. */
const MOST_HEAD_BYTES = 600_000;

/** One line that says what comes, to go before the small and then the large picture. */
export const photoHead = ({ id: _, ...rest }: Photo, small: number): string =>
  `${JSON.stringify({ ...rest, small } satisfies z.infer<typeof headSchema>)}\n`;

/** Takes apart what `photoHead` begins. Nothing if it isn't that, or if the pictures aren't JPEG. */
export function readPhoto(
  id: string,
  bytes: Uint8Array,
): { photo: Photo; small: Uint8Array; large: Uint8Array } | undefined {
  const end = bytes.subarray(0, MOST_HEAD_BYTES).indexOf(10);
  if (end < 0) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes.subarray(0, end)));
  } catch {
    return undefined;
  }
  const head = headSchema.safeParse(value);
  if (!head.success) return undefined;
  const { small: length, ...rest } = head.data;
  const small = bytes.subarray(end + 1, end + 1 + length);
  const large = bytes.subarray(end + 1 + length);
  if (!isJpeg(small) || !isJpeg(large)) return undefined;
  return { photo: { id, ...rest }, small, large };
}

const isJpeg = (bytes: Uint8Array) => bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;

/**
 * The diver's own photos of a dive and of those combined into it, in the order they were taken. Without a time, they come
 * last.
 */
export function photosOf(dive: Dive, photos: Photo[]): Photo[] {
  const ids = idsOf(dive);
  return photos
    .filter((photo) => !photo.credit && ids.includes(photo.dive))
    .toSorted((a, b) => (a.takenAt ?? "9999").localeCompare(b.takenAt ?? "9999"));
}

/**
 * The name of a photo in a backup. It says everything about it, so that the files can be put back from wherever they
 * end up: `2026-05-01T101230.DIVE.PHOTO.jpg`. Except for the credit of a reference photo, and the animals in one of the
 * diver's own and whether it is a favourite, which are in lists beside it.
 */
export const fileNameOf = ({ id, dive, takenAt, credit }: Photo): string =>
  `${credit ? "reference" : (takenAt?.replaceAll(":", "") ?? "no-time")}.${dive}.${id}.jpg`;

/** Reads such a name, with or without folders before it. */
export function readFileName(
  path: string,
): { known: Pick<Photo, "id" | "dive" | "takenAt">; isReference: boolean } | undefined {
  const name = path.split("/").at(-1) ?? "";
  const match = name.match(
    /^(?:(\d{4}-\d\d-\d\dT\d\d)(\d\d)(\d\d)|no-time|(reference))\.([^.]+)\.([^.]+)\.jpg$/,
  );
  if (!match) return undefined;
  const [, hour, minute, second, reference, dive, id] = match;
  const found = photoSchema.pick({ id: true, dive: true, takenAt: true }).safeParse({
    id,
    dive,
    ...(hour && { takenAt: `${hour}:${minute}:${second}` }),
  });
  return found.success ? { known: found.data, isReference: reference !== undefined } : undefined;
}

/** The photos that go when a dive is deleted. Not those of a part of it that is also in another dive. */
export function photosLostWith(dive: Dive, dives: Dive[], photos: Photo[]): Photo[] {
  const others = new Set(dives.filter(({ id }) => id !== dive.id).flatMap(idsOf));
  const ids = idsOf(dive).filter((id) => !others.has(id));
  return photos.filter((photo) => ids.includes(photo.dive));
}

/** "1 photo", "2 photos". */
export const countPhotos = (photos: number) => `${photos} ${photos === 1 ? "photo" : "photos"}`;

/** The file in a backup that says whose the reference photos in it are. */
export const CREDITS = "Reference photos.json";
/** The one that says which animals are in the diver's own. */
export const ANIMALS = "Animals in photos.json";
/** The one that says which of those are the favourites, and of which animals. */
export const FAVOURITES = "Favourite photos.json";

/** A list of something about photos, by the id of the photo. Those without it are left out. */
export const writeList = (photos: Photo[], about: "credit" | "animals" | "favouriteOf") =>
  JSON.stringify(
    Object.fromEntries(photos.flatMap((photo) => (photo[about] ? [[photo.id, photo[about]]] : []))),
    null,
    2,
  );

const listSchema = z.record(z.string(), z.unknown());

/** Reads such a list. What isn't as it should be is left out. */
function readList<T>(text: string, schema: z.ZodType<T>): Map<string, T> {
  try {
    const said = Object.entries(listSchema.parse(JSON.parse(text)));
    return new Map(
      said.flatMap(([id, value]) => {
        const read = schema.safeParse(value);
        return read.success ? [[id, read.data] as const] : [];
      }),
    );
  } catch {
    return new Map();
  }
}

export const readCredits = (text: string) => readList(text, creditSchema);
export const readAnimals = (text: string) => readList(text, animalNamesSchema);
