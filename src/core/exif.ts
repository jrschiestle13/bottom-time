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

/** The parts of a JPEG that say how to show it: from JFIF, the colour profile, and Adobe's for how colours are stored. */
const NEEDED = new Map([
  [0xe0, "JFIF"],
  [0xe2, "ICC_PROFILE"],
  [0xee, "Adobe"],
]);

/** A JPEG without what else was written into it, such as where it was taken. Nothing if it isn't one. */
export function withoutExtras(
  bytes: Uint8Array<ArrayBuffer>,
): Uint8Array<ArrayBuffer>[] | undefined {
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8) return undefined;
  const kept = [bytes.subarray(0, 2)];
  for (let at = 2; at + 4 <= bytes.length; ) {
    const [mark, kind = 0, high = 0, low = 0] = bytes.subarray(at, at + 4);
    if (mark !== 0xff) return undefined;
    // The picture itself, up to the end.
    if (kind === 0xda) return [...kept, bytes.subarray(at)];
    const end = at + 2 + high * 256 + low;
    const isExtra = (kind >= 0xe0 && kind <= 0xef) || kind === 0xfe;
    const name = NEEDED.get(kind);
    if (!isExtra || (name && textAt(bytes, at + 4, name.length) === name))
      kept.push(bytes.subarray(at, end));
    at = end;
  }
  return undefined;
}

/** Where the TIFF part begins, right after its name. */
function findExif(bytes: Uint8Array): number | undefined {
  // In JPEG "Exif" and two zeros, in PNG "eXIf", in WebP "EXIF" and a length. Then "II*" or "MM*" for the order of bytes.
  for (let at = bytes.indexOf(0x58); at >= 0; at = bytes.indexOf(0x58, at + 1)) {
    if (textAt(bytes, at - 1, 4) === "EXIF") {
      // Some programs also write the name that JPEG has.
      for (const start of [at + 7, at + 13]) if (isTiff(bytes, start)) return start;
    }
    if (textAt(bytes, at - 1, 4) === "eXIf" && isTiff(bytes, at + 3)) return at + 3;
  }
  for (let at = bytes.indexOf(0x45); at >= 0; at = bytes.indexOf(0x45, at + 1)) {
    if (textAt(bytes, at, 6) === "Exif\0\0" && isTiff(bytes, at + 6)) return at + 6;
  }
  return undefined;
}

const textAt = (bytes: Uint8Array, at: number, length: number) =>
  String.fromCharCode(...bytes.subarray(Math.max(0, at), at + length));

const isTiff = (bytes: Uint8Array, at: number) => ["II*\0", "MM\0*"].includes(textAt(bytes, at, 4));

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
