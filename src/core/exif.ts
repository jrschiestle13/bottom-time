import { z } from "zod";

// Reads when a photo was taken from what the camera wrote into it (Exif 2.32, in the layout of TIFF 6.0).

const EXIF_PART = 0x8769;
/** When it was taken, and when it was made digital, which is the same for a digital camera. */
const TAKEN = [0x9003, 0x9004];

/** Such as `2026-05-01T10:12:30`, by the clock of the camera. Nothing if the photo doesn't say. */
export function takenAt(bytes: Uint8Array): string | undefined {
  const start = findExif(bytes);
  if (start === undefined) return undefined;
  const view = new DataView(bytes.buffer, bytes.byteOffset + start, bytes.byteLength - start);
  try {
    const little = view.getUint16(0) === 0x4949;
    const part = entries(view, view.getUint32(4, little), little).get(EXIF_PART);
    if (part === undefined) return undefined;
    const found = entries(view, view.getUint32(part, little), little);
    for (const tag of TAKEN) {
      const at = found.get(tag);
      const time = at === undefined ? undefined : readTime(view, view.getUint32(at, little));
      if (time) return time;
    }
  } catch (error) {
    // It points past its end, so it is damaged or was cut off.
    if (!(error instanceof RangeError)) throw error;
  }
  return undefined;
}

/** Where the TIFF part begins, right after its name. */
function findExif(bytes: Uint8Array): number | undefined {
  // "Exif", two zeros, then "II*" or "MM" for the order of the bytes.
  for (let at = bytes.indexOf(0x45); at >= 0; at = bytes.indexOf(0x45, at + 1)) {
    const name = String.fromCharCode(...bytes.subarray(at, at + 10));
    if (name === "Exif\0\0II*\0" || name === "Exif\0\0MM\0*") return at + 6;
  }
  return undefined;
}

/** Where the value of each entry in a list is. */
function entries(view: DataView, at: number, little: boolean): Map<number, number> {
  const found = new Map<number, number>();
  const count = view.getUint16(at, little);
  for (let index = 0; index < count; index++) {
    const entry = at + 2 + index * 12;
    found.set(view.getUint16(entry, little), entry + 8);
  }
  return found;
}

/** Such as `2026:05:01 10:12:30`. A camera whose clock was never set can write zeros or blanks. */
function readTime(view: DataView, at: number): string | undefined {
  let text = "";
  for (let index = 0; index < 19; index++) text += String.fromCharCode(view.getUint8(at + index));
  const match = text.match(/^(\d{4}):(\d\d):(\d\d) ((?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d)$/);
  if (!match) return undefined;
  const [, year, month, day, time] = match;
  const date = `${year}-${month}-${day}`;
  return z.iso.date().safeParse(date).success && Number(year) > 1900
    ? `${date}T${time}`
    : undefined;
}
