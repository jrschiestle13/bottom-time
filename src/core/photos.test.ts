import { describe, expect, it } from "vitest";
import { takenAt } from "./exif";
import { fileNameOf, type Photo, photoHead, photosOf, readFileName, readPhoto } from "./photos";
import { toDive } from "./source";
import { bytesOf, checksum, readZip, ZipWriter } from "./zip";

const photo: Photo = {
  id: "p1",
  dive: "d1",
  width: 2048,
  height: 1365,
  takenAt: "2026-05-01T10:12:30",
};
const text = (value: string) => new TextEncoder().encode(value);
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 10, 7]);

/** The start of a photo in which a camera wrote these times. */
function camera(times: Record<number, string>, little = true) {
  const view = new DataView(new ArrayBuffer(400));
  const tags = Object.entries(times);
  view.setUint16(0, little ? 0x4949 : 0x4d4d);
  view.setUint16(2, 42, little);
  view.setUint32(4, 8, little);
  view.setUint16(8, 1, little);
  view.setUint16(10, 0x8769, little);
  view.setUint32(18, 30, little);
  view.setUint16(30, tags.length, little);
  tags.forEach(([tag, time], index) => {
    const at = 100 + index * 20;
    view.setUint16(32 + index * 12, Number(tag), little);
    view.setUint32(40 + index * 12, at, little);
    text(time).forEach((byte, place) => {
      view.setUint8(at + place, byte);
    });
  });
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe1,
    1,
    150,
    ...text("Exif\0\0"),
    ...new Uint8Array(view.buffer),
  ]);
}

describe("when a photo was taken", () => {
  it("is read in both orders of bytes", () => {
    for (const little of [true, false]) {
      expect(takenAt(camera({ 36867: "2026:05:01 10:12:30" }, little))).toBe("2026-05-01T10:12:30");
    }
  });

  it("falls back on when it was made digital", () => {
    const times = { 36867: "0000:00:00 00:00:00", 36868: "2026:05:01 10:12:30" };
    expect(takenAt(camera(times))).toBe("2026-05-01T10:12:30");
  });

  it.each([
    "0000:00:00 00:00:00",
    "    :  :     :  :  ",
    "2026:02:30 10:00:00",
    "2026:05:01 25:00:00",
  ])("is unknown if the camera wrote %j", (time) =>
    expect(takenAt(camera({ 36867: time }))).toBeUndefined(),
  );

  it("is unknown if nothing says so, or the photo is cut off", () => {
    expect(takenAt(jpeg)).toBeUndefined();
    const whole = camera({ 36867: "2026:05:01 10:12:30" });
    for (let length = 0; length < 131; length++) {
      expect(takenAt(whole.subarray(0, length))).toBeUndefined();
    }
  });
});

describe("a photo on its way to the server", () => {
  const packed = (value: Photo = photo, small = jpeg.length) =>
    new Uint8Array([...text(photoHead(value, small)), ...jpeg, ...jpeg]);

  it("comes out as it went in", () => {
    expect(readPhoto("p1", packed())).toEqual({ photo, small: jpeg, large: jpeg });
  });

  it("is refused if anything about it is wrong", () => {
    expect(readPhoto("p1", jpeg)).toBeUndefined();
    expect(readPhoto("p1", packed(photo, 3))).toBeUndefined();
    expect(readPhoto("p1", packed(photo, 900))).toBeUndefined();
    expect(readPhoto("p1", packed({ ...photo, width: 0 }))).toBeUndefined();
    expect(readPhoto("p1", packed({ ...photo, takenAt: "yesterday" }))).toBeUndefined();
  });
});

describe("the photos of a dive", () => {
  it("are also those of dives combined into it, by time, with unknown times last", () => {
    const combined = [{ id: "d2", fields: {}, sources: [], filled: [] }];
    const dive = toDive({ id: "d1", version: 1, fields: { combined }, sources: [] });
    const { takenAt: _, ...untimed } = { ...photo, id: "p0" };
    const later = { ...photo, id: "p2", takenAt: "2026-05-01T11:00:00" };
    const other = { ...photo, id: "p3", dive: "d2", takenAt: "2026-05-01T10:30:00" };
    const elsewhere = { ...photo, id: "p4", dive: "d9" };
    const found = photosOf(dive, [untimed, later, elsewhere, other, photo]);
    expect(found.map(({ id }) => id)).toEqual(["p1", "p3", "p2", "p0"]);
  });
});

describe("the name of a photo in a backup", () => {
  it("says everything about it", () => {
    expect(fileNameOf(photo)).toBe("2026-05-01T101230.d1.p1.jpg");
    const { takenAt: _, ...untimed } = photo;
    const { width: _w, height: _h, ...known } = photo;
    expect(readFileName(`A reef/${fileNameOf(photo)}`)).toEqual(known);
    expect(readFileName(fileNameOf(untimed))).toEqual({ id: "p1", dive: "d1" });
  });

  it("isn't any other name", () => {
    for (const name of [
      "IMG_1.jpg",
      "2026-05-01.d1.p1.jpg",
      "no-time.d1.p1.png",
      "no-time.new.p1.jpg",
    ]) {
      expect(readFileName(name)).toBeUndefined();
    }
  });
});

describe("a ZIP file", () => {
  const files = { "a reef/ö.jpg": jpeg, "empty.txt": new Uint8Array(), "b.txt": text("hello") };
  const written = () => {
    const zip = new ZipWriter();
    const parts = Object.entries(files).flatMap(([name, bytes]) => [zip.add(name, bytes), bytes]);
    return new Uint8Array([...parts, zip.finish()].flatMap((part) => [...part]));
  };
  const reader = (all: Uint8Array) => async (from: number, to: number) => all.subarray(from, to);

  it("gives back what was put in", async () => {
    const all = written();
    const read = reader(all);
    const found = await readZip(all.length, read);
    expect(found?.map(({ name }) => name)).toEqual(Object.keys(files));
    for (const entry of found ?? []) {
      expect(await read(...(await bytesOf(entry, read)))).toEqual(
        files[entry.name as keyof typeof files],
      );
    }
  });

  it("has the usual checksum", () => {
    expect(checksum(text("123456789"))).toBe(0xcbf43926);
  });

  it("isn't found in other files", async () => {
    for (const other of [new Uint8Array(), jpeg, new Uint8Array(100), written().subarray(0, 60)]) {
      expect(await readZip(other.length, reader(other))).toBeUndefined();
    }
  });
});
