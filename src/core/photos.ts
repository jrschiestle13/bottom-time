import { z } from "zod";
import type { Dive } from "./dive";
import { idsOf } from "./places";
import { idSchema } from "./source";

/** The time a camera wrote down, by its own clock, or as it was corrected to the clock at the dive site. */
const takenSchema = z.iso.datetime({ local: true, precision: 0 }).regex(/\d$/);

const photoSchema = z.strictObject({
  id: idSchema,
  /** The dive it was added to, which can be part of another by now. */
  dive: idSchema,
  /** Of the large picture, in pixels. */
  width: z.number().int().min(1).max(10_000),
  height: z.number().int().min(1).max(10_000),
  takenAt: takenSchema.optional(),
});

/** What is known of a photo. The pictures are apart. */
export type Photo = z.infer<typeof photoSchema>;

/** The longest side of the pictures, in pixels. */
export const SIDES = { large: 2048, small: 640 } as const;
export type PhotoSize = keyof typeof SIDES;

/** Both pictures of one photo together. Several times what they usually have. */
export const MOST_PHOTO_BYTES = 5_000_000;

const headSchema = photoSchema.omit({ id: true }).extend({ small: z.number().int().min(1) });
/** Several times what that takes. */
const MOST_HEAD_BYTES = 1000;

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

/** The photos of a dive and of those combined into it, in the order they were taken. Without a time, they come last. */
export function photosOf(dive: Dive, photos: Photo[]): Photo[] {
  const ids = idsOf(dive);
  return photos
    .filter((photo) => ids.includes(photo.dive))
    .toSorted((a, b) => (a.takenAt ?? "9999").localeCompare(b.takenAt ?? "9999"));
}

/**
 * The name of a photo in a backup. It says everything about it, so that the files can be put back from wherever they
 * end up: `2026-05-01T101230.DIVE.PHOTO.jpg`.
 */
export const fileNameOf = ({ id, dive, takenAt }: Photo): string =>
  `${takenAt?.replaceAll(":", "") ?? "no-time"}.${dive}.${id}.jpg`;

/** Reads such a name, with or without folders before it. */
export function readFileName(path: string): Pick<Photo, "id" | "dive" | "takenAt"> | undefined {
  const name = path.split("/").at(-1) ?? "";
  const match = name.match(
    /^(?:(\d{4}-\d\d-\d\dT\d\d)(\d\d)(\d\d)|no-time)\.([^.]+)\.([^.]+)\.jpg$/,
  );
  if (!match) return undefined;
  const [, hour, minute, second, dive, id] = match;
  const found = photoSchema.pick({ id: true, dive: true, takenAt: true }).safeParse({
    id,
    dive,
    ...(hour && { takenAt: `${hour}:${minute}:${second}` }),
  });
  return found.success ? found.data : undefined;
}

/** The photos that go when a dive is deleted. Not those of a part of it that is also in another dive. */
export function photosLostWith(dive: Dive, dives: Dive[], photos: Photo[]): Photo[] {
  const others = new Set(dives.filter(({ id }) => id !== dive.id).flatMap(idsOf));
  const ids = idsOf(dive).filter((id) => !others.has(id));
  return photos.filter((photo) => ids.includes(photo.dive));
}

/** "1 photo", "2 photos". */
export const countPhotos = (photos: number) => `${photos} ${photos === 1 ? "photo" : "photos"}`;
