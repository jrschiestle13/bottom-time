import { isFavourite, photosByAnimal } from "../core/animals";
import type { Dive } from "../core/dive";
import {
  ANIMALS,
  CREDITS,
  FAVOURITES,
  fileNameOf,
  MOST_PHOTO_BYTES,
  type Photo,
  readAnimals,
  readCredits,
  readFileName,
  writeList,
} from "../core/photos";
import { idsOf } from "../core/places";
import { referencesFor } from "../core/site-photo";
import { bytesOf, readZip, type ZipEntry, ZipWriter } from "../core/zip";
import { ApiError, fetchPicture } from "./api";
import { prepareAgain, type Ready } from "./pictures";

/** Several files of this many bytes, because a phone may not manage a very large one. */
const FILE = 300_000_000;

/** What a folder can't have in its name on some computer. */
// biome-ignore lint/suspicious/noControlCharactersInRegex: those are among them
const FORBIDDEN = /[\\/:*?"<>|\u0000-\u001f]+/g;

/** A folder for each dive, so that the photos can be looked at without this app. */
function folderOf({ date, entryTime, siteName }: Dive): string {
  const when = [date ?? "No date", entryTime?.replace(":", "")].filter(Boolean).join(" ");
  return `${when} ${siteName ?? "Site not recorded"}`
    .replace(FORBIDDEN, " ")
    .slice(0, 80)
    .replace(/[. ]+$/, "");
}

/**
 * Hands over ZIP files with all photos, one after the other. `tell` hears how many are done. One that was deleted on
 * another device in the meantime is left out.
 */
export async function savePhotos(
  photos: Photo[],
  dives: Dive[],
  onFile: (content: Blob, number: number) => void,
  tell: (done: number) => void,
): Promise<{ files: number; saved: number }> {
  const folders = new Map<string, string>();
  const taken = new Set<string>();
  for (const dive of dives) {
    if (!photos.some((photo) => idsOf(dive).includes(photo.dive))) continue;
    const name = folderOf(dive);
    let own = name;
    // A computer may not tell capitals apart.
    for (let count = 2; taken.has(own.toLowerCase()); count++) own = `${name} (${count})`;
    taken.add(own.toLowerCase());
    for (const id of idsOf(dive)) folders.set(id, own);
  }
  let zip = new ZipWriter();
  let parts: BlobPart[] = [];
  /** What is in the file so far. */
  let packed: Photo[] = [];
  let [files, saved] = [0, 0];
  const finish = () => {
    for (const [name, about] of [
      [CREDITS, "credit"],
      [ANIMALS, "animals"],
      [FAVOURITES, "favouriteOf"],
    ] as const) {
      if (!packed.some((photo) => photo[about])) continue;
      const list = new TextEncoder().encode(writeList(packed, about));
      parts.push(zip.add(name, list), list);
    }
    packed = [];
    onFile(new Blob([...parts, zip.finish()], { type: "application/zip" }), ++files);
    zip = new ZipWriter();
    parts = [];
  };
  for (const [index, photo] of photos.entries()) {
    tell(index);
    const picture = await fetchPicture(photo.id).catch((error) => {
      if (error instanceof ApiError && error.status === 404) return undefined;
      throw error;
    });
    if (!picture) continue;
    if (parts.length > 0 && zip.size + picture.size > FILE) finish();
    const name = `${folders.get(photo.dive) ?? "Other dives"}/${fileNameOf(photo)}`;
    parts.push(zip.add(name, new Uint8Array(await picture.arrayBuffer())), picture);
    packed.push(photo);
    saved++;
  }
  finish();
  return { files, saved };
}

interface Found {
  known: Pick<Photo, "id" | "dive" | "takenAt" | "credit" | "animals" | "favouriteOf">;
  open: () => Promise<Blob>;
}

/** The photos in these files: ZIP files, or photos that were taken out of one. */
async function find(
  files: File[],
): Promise<Pick<Restored, "other" | "uncredited"> & { found: Found[] }> {
  const found: Found[] = [];
  let other = 0;
  let uncredited = 0;
  for (const file of files) {
    const single = readFileName(file.name);
    if (single?.isReference) {
      uncredited++;
      continue;
    }
    if (single) {
      found.push({ known: single.known, open: async () => file });
      continue;
    }
    const read = async (from: number, to: number) =>
      new Uint8Array(await file.slice(from, to).arrayBuffer());
    const entries = await readZip(file.size, read);
    if (!entries) other++;
    const opened = async (entry: ZipEntry) => {
      const part = file.slice(...(await bytesOf(entry, read)));
      return entry.isPacked ? unpacked(part) : part;
    };
    // More than one if several backups were packed together.
    const listed = async <T>(name: string, read: (text: string) => Map<string, T>) => {
      const all = new Map<string, T>();
      for (const entry of entries ?? []) {
        if (entry.name.split("/").at(-1) !== name) continue;
        const text = await opened(entry).then(
          (part) => part.text(),
          () => "",
        );
        for (const [id, value] of read(text)) all.set(id, value);
      }
      return all;
    };
    const credits = await listed(CREDITS, readCredits);
    const animals = await listed(ANIMALS, readAnimals);
    const favourites = await listed(FAVOURITES, readAnimals);
    for (const entry of entries ?? []) {
      const named = readFileName(entry.name);
      if (!named) continue;
      const credit = named.isReference ? credits.get(named.known.id) : undefined;
      // It may not be shown without.
      if (named.isReference && !credit) {
        uncredited++;
        continue;
      }
      const tagged = named.isReference ? undefined : animals.get(named.known.id);
      const favouriteOf = named.isReference ? undefined : favourites.get(named.known.id);
      const known = {
        ...named.known,
        ...(credit && { credit }),
        ...(tagged && { animals: tagged }),
        ...(favouriteOf && { favouriteOf }),
      };
      found.push({ known, open: () => opened(entry) });
    }
  }
  return { found, other, uncredited };
}

/** Up to a limit, since a small file can unpack to a huge one. */
async function unpacked(part: Blob): Promise<Blob> {
  const reader = part.stream().pipeThrough(new DecompressionStream("deflate-raw")).getReader();
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  for (let next = await reader.read(); next.value; next = await reader.read()) {
    parts.push(next.value);
    size += next.value.length;
    if (size <= MOST_PHOTO_BYTES) continue;
    await reader.cancel();
    throw new Error("There is too much in it.");
  }
  return new Blob(parts);
}

export interface Restored {
  added: number;
  /** In the log already. */
  already: number;
  /** Their dive isn't in the log. */
  homeless: number;
  damaged: number;
  /** Reference photos in a file that doesn't say who made them. */
  uncredited: number;
  /** Files that aren't a backup of photos. */
  other: number;
}

/** Puts back the photos that aren't in the log. Whatever stops it leaves `result` as far as it came. */
export async function restorePhotos(
  files: File[],
  photos: Photo[],
  dives: Dive[],
  add: (dive: string, ready: Ready) => Promise<void>,
  result: Restored,
  tell: (done: number, all: number) => void,
): Promise<void> {
  const { found, other, uncredited } = await find(files);
  Object.assign(result, { other, uncredited });
  const here = new Set(photos.map(({ id }) => id));
  const references = photos.filter(({ credit }) => credit);
  const chosen = new Set<string>();
  for (const [key, [first]] of photosByAnimal(dives, photos)) {
    if (first && isFavourite(first, key)) chosen.add(key);
  }
  const diveOf = new Map(dives.flatMap((one) => idsOf(one).map((id) => [id, one] as const)));
  for (const [index, photo] of found.entries()) {
    tell(index, found.length);
    const { dive, favouriteOf, ...known } = photo.known;
    // An animal has one favourite too, and the one in the log was chosen later.
    const still = favouriteOf?.filter((animal) => !chosen.has(animal)) ?? [];
    const rest = { ...known, ...(still.length > 0 && { favouriteOf: still }) };
    const place = diveOf.get(dive);
    // A site has one reference photo. The one in the log was chosen later.
    const isReplaced = rest.credit && place && referencesFor(place, dives, references).length > 0;
    if (here.has(rest.id) || isReplaced) result.already++;
    else if (!place) result.homeless++;
    else {
      const ready = await photo
        .open()
        .then((large) => prepareAgain(large, rest))
        .catch(() => undefined);
      const isAdded =
        ready !== undefined &&
        (await add(dive, ready).then(
          () => true,
          (error) => {
            // Something is wrong with this one, which mustn't keep back the others.
            if (error instanceof ApiError && [400, 413].includes(error.status ?? 0)) return false;
            throw error;
          },
        ));
      if (isAdded) {
        here.add(rest.id);
        for (const animal of still) chosen.add(animal);
        result.added++;
      } else result.damaged++;
    }
  }
}
