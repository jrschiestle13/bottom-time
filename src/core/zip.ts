// Files in one ZIP file, as they are: photos don't get smaller by packing them. Written after the description of the
// format that PKWARE publishes (APPNOTE.TXT 6.3).

const LOCAL = 0x04034b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
/** Names are in UTF-8. */
const UTF8 = 0x0800;
/** 1 January 1980, the first day the format knows. The real time is in the names. */
const NO_DATE = 0x0021;

/** Writes one file after the other, so that nobody has to hold them all. Not for 4 GB or more. */
export class ZipWriter {
  /** How long it is so far. */
  size = 0;
  readonly #central: Uint8Array<ArrayBuffer>[] = [];

  /** What to write for this file, before its own bytes. */
  add(name: string, bytes: Uint8Array): Uint8Array<ArrayBuffer> {
    const path = new TextEncoder().encode(name);
    // From the version needed up to the length of the name, both lists say the same.
    const shared = [
      [2, 20],
      [2, UTF8],
      [2, 0],
      [2, 0],
      [2, NO_DATE],
      [4, checksum(bytes)],
      [4, bytes.length],
      [4, bytes.length],
      [2, path.length],
      [2, 0],
    ] as const;
    const local = join(numbers([4, LOCAL], ...shared), path);
    this.#central.push(
      join(
        numbers([4, CENTRAL], [2, 20], ...shared, [2, 0], [2, 0], [2, 0], [4, 0], [4, this.size]),
        path,
      ),
    );
    this.size += local.length + bytes.length;
    return local;
  }

  /** What to write at the end. */
  finish(): Uint8Array<ArrayBuffer> {
    const list = join(...this.#central);
    const { length } = this.#central;
    return join(
      list,
      numbers(
        [4, END],
        [2, 0],
        [2, 0],
        [2, length],
        [2, length],
        [4, list.length],
        [4, this.size],
        [2, 0],
      ),
    );
  }
}

export interface ZipEntry {
  name: string;
  /** Packed with "deflate", as other programs do it. */
  isPacked: boolean;
  /** Where its own heading is, and how many bytes come after that. */
  at: number;
  length: number;
}

/** Reads part of a file. */
type Read = (from: number, to: number) => Promise<Uint8Array>;

/** What is in a ZIP file, or nothing if it isn't one that can be read. */
export async function readZip(size: number, read: Read): Promise<ZipEntry[] | undefined> {
  try {
    // A remark of up to 65,535 characters can come after the end.
    const tail = viewOf(await read(Math.max(0, size - 65_557), size));
    let end = tail.byteLength - 22;
    while (tail.getUint32(end, true) !== END) end--;
    const count = tail.getUint16(end + 10, true);
    const from = tail.getUint32(end + 16, true);
    const list = await read(from, from + tail.getUint32(end + 12, true));
    const view = viewOf(list);
    const found: ZipEntry[] = [];
    let at = 0;
    for (let index = 0; index < count; index++) {
      if (view.getUint32(at, true) !== CENTRAL) return undefined;
      const method = view.getUint16(at + 10, true);
      const name = view.getUint16(at + 28, true);
      if (method === 0 || method === 8) {
        found.push({
          name: new TextDecoder().decode(list.subarray(at + 46, at + 46 + name)),
          isPacked: method === 8,
          at: view.getUint32(at + 42, true),
          length: view.getUint32(at + 20, true),
        });
      }
      at += 46 + name + view.getUint16(at + 30, true) + view.getUint16(at + 32, true);
    }
    return found;
  } catch (error) {
    if (error instanceof RangeError) return undefined;
    throw error;
  }
}

/** Where the bytes of a file in it are. The heading before them can be longer than the list says. */
export async function bytesOf({ at, length }: ZipEntry, read: Read): Promise<[number, number]> {
  const view = viewOf(await read(at, at + 30));
  if (view.byteLength < 30 || view.getUint32(0, true) !== LOCAL)
    throw new Error("Damaged ZIP file");
  const from = at + 30 + view.getUint16(26, true) + view.getUint16(28, true);
  return [from, from + length];
}

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Numbers one after another, each with how many bytes it takes. The lowest byte comes first. */
function numbers(...values: (readonly [size: 2 | 4, value: number])[]): Uint8Array {
  const view = new DataView(new ArrayBuffer(values.reduce((sum, [size]) => sum + size, 0)));
  let at = 0;
  for (const [size, value] of values) {
    if (size === 2) view.setUint16(at, value, true);
    else view.setUint32(at, value, true);
    at += size;
  }
  return new Uint8Array(view.buffer);
}

function join(...parts: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const all = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 0));
  let at = 0;
  for (const part of parts) {
    all.set(part, at);
    at += part.length;
  }
  return all;
}

const TABLE = Uint32Array.from({ length: 256 }, (_, start) => {
  let value = start;
  for (let bit = 0; bit < 8; bit++) value = value & 1 ? (value >>> 1) ^ 0xedb88320 : value >>> 1;
  return value;
});

/** CRC-32, by which programs notice a damaged file. */
export function checksum(bytes: Uint8Array): number {
  let value = 0xffffffff;
  for (const byte of bytes) value = (value >>> 8) ^ (TABLE[(value ^ byte) & 0xff] as number);
  return (value ^ 0xffffffff) >>> 0;
}
