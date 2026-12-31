import { takenAt, withoutExtras } from "../core/exif";
import { MOST_PHOTO_BYTES, type Photo, SIDES } from "../core/photos";

/** A photo ready to be sent. */
export interface Ready {
  photo: Omit<Photo, "dive">;
  small: Blob;
  large: Blob;
}

/** A photo that was chosen, but not read yet. */
export interface Choice {
  /** To name it in a message. */
  name: string;
  /** Known before it is read only for one that isn't on this device. */
  id?: string;
  /** Nothing if it can't be opened. */
  open: () => Promise<Ready | undefined>;
}

/** What browsers can open. An iPhone turns its own format into JPEG when it is asked for these. */
export const PICTURES = "image/jpeg,image/png,image/webp";

/**
 * Makes the two pictures that are kept of a photo. Drawing them anew also drops what the camera wrote into the file,
 * such as where it was. Nothing if the browser can't open it. `other` is the same photo in a form that it can, for when
 * it doesn't know this one, and `name` is what it is known by where it comes from.
 */
export async function prepare(
  file: Blob,
  { name, other }: { name?: string; other?: () => Promise<Blob> } = {},
): Promise<Ready | undefined> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  const picture = (await open(file)) ?? (other && (await open(await other())));
  if (!picture) return undefined;
  try {
    const large = await draw(picture, SIDES.large);
    const small = await draw(picture, SIDES.small);
    const time = takenAt(bytes);
    const { width, height } = large;
    const photo = {
      id: name ?? (await nameFor(bytes)),
      width,
      height,
      ...(time && { takenAt: time }),
    };
    return { photo, small: small.blob, large: large.blob };
  } finally {
    picture.close();
  }
}

/**
 * The same for a photo from a backup, whose large picture stays as it is. If another program has changed the file since,
 * it is drawn anew like any other.
 */
export async function prepareAgain(
  large: Blob,
  known: Pick<Photo, "id" | "takenAt" | "credit" | "animals" | "favouriteOf">,
): Promise<Ready | undefined> {
  const bytes = new Uint8Array(await large.arrayBuffer());
  const picture = await open(large);
  if (!picture) return undefined;
  try {
    const isOurs =
      sizeOf(withoutExtras(bytes)) === bytes.length &&
      // Leaves room for the small one.
      bytes.length < MOST_PHOTO_BYTES * 0.9 &&
      Math.max(picture.width, picture.height) <= SIDES.large;
    const { width, height, blob } = isOurs
      ? { width: picture.width, height: picture.height, blob: large }
      : await draw(picture, SIDES.large);
    const small = (await draw(picture, SIDES.small)).blob;
    return { photo: { ...known, width, height }, small, large: blob };
  } finally {
    picture.close();
  }
}

const sizeOf = (parts: Uint8Array[] = []) => parts.reduce((sum, { length }) => sum + length, 0);

/** The right way up, as the camera was held. */
const open = (file: Blob) => createImageBitmap(file).catch(() => undefined);

/** The same photo always gets the same one, so that adding it twice does nothing. */
export async function nameFor(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(hash.subarray(0, 16), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function draw(picture: ImageBitmap, side: number) {
  const scale = Math.min(1, side / Math.max(picture.width, picture.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(picture.width * scale));
  canvas.height = Math.max(1, Math.round(picture.height * scale));
  const { width, height } = canvas;
  const pen = canvas.getContext("2d");
  if (!pen) throw new Error("No canvas");
  // What can be seen through would come out black.
  pen.fillStyle = "white";
  pen.fillRect(0, 0, width, height);
  pen.imageSmoothingQuality = "high";
  pen.drawImage(picture, 0, 0, width, height);
  const blob = await new Promise<Blob | null>((done) => {
    canvas.toBlob(done, "image/jpeg", 0.85);
  });
  // Some browsers write a few details of their own into it.
  const parts = blob && withoutExtras(new Uint8Array(await blob.arrayBuffer()));
  if (!parts) throw new Error("No picture");
  return { blob: new Blob(parts, { type: "image/jpeg" }), width, height };
}
