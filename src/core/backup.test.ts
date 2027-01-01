import { describe, expect, it } from "vitest";
import { logbook } from "../../fixtures/logbook";
import { inPieces, readBackup, type SavedDive, savedDiveSchema, writeBackup } from "./backup";
import { FIELD_KEYS } from "./dive";
import type { TrainingEntry } from "./training";

const dives: SavedDive[] = logbook.map(({ dive }, index) => ({
  id: `dive-${index}`,
  version: index + 1,
  fields: {
    ...dive,
    // The fields that no made-up dive has.
    ...(index === 0 && { guide: "Made-up Guide", albumLink: "https://photos.example/album" }),
    ...(index === 3 && { cleared: ["notes"], removedFromTanks: [["startBar"]] }),
  },
  sources:
    index === 4
      ? [
          {
            id: "source",
            kind: "suunto",
            key: "watch@time",
            fields: { maxDepthMeters: 12 },
            files: { original: "H4sIAA==", series: "H4sI" },
          },
        ]
      : [],
}));

describe("backup", () => {
  it.each([101, 3000])("refuses dives combined with each other %i deep", (depth) => {
    const [before, after] = ['{"combined":[{"id":"a","fields":', ',"sources":[],"filled":[]}]}'];
    const fields = `${before.repeat(depth)}{}${after.repeat(depth)}`;
    const file = writeBackup([], [], [], new Date(0)).replace(
      '"dives": []',
      `"dives": [{"id":"a","version":1,"fields":${fields},"sources":[]}]`,
    );
    expect(readBackup(file)).toHaveProperty("problem");
  });

  it("reads back exactly what it wrote", () => {
    const covered = new Set(dives.flatMap(({ fields }) => Object.keys(fields)));
    expect(FIELD_KEYS.filter((key) => !covered.has(key))).toEqual([]);
    const members = { places: [{ name: "Unguja", country: "Tanzania" }], dives: ["dive-1"] };
    const placeGroups = [
      { id: "group", name: "Zanzibar", ...members, apart: { places: [], dives: ["dive-2"] } },
    ];
    const training: TrainingEntry[] = [
      { id: "deep", kind: "earned", name: "Deep Diver", agency: "PADI", date: "2025-05" },
      { id: "some-day", kind: "goal", dives: 100 },
    ];
    expect(readBackup(writeBackup(dives, placeGroups, training, new Date(0)))).toEqual({
      dives,
      placeGroups,
      training,
    });
    expect(readBackup(writeBackup([], [], [], new Date(0)))).toEqual({
      dives: [],
      placeGroups: [],
      training: [],
    });
  });

  it.each([1, 2, 3, 4, 5, 6])("still reads version %i", (version) => {
    const old = writeBackup(dives, [], [], new Date(0)).replace(
      '"version": 7',
      `"version": ${version}`,
    );
    const { placeGroups: _, training: __, ...before } = JSON.parse(old);
    expect(before.version).toBe(version);
    expect(readBackup(JSON.stringify(before))).toEqual({ dives, placeGroups: [], training: [] });
  });

  it.each([
    ["something else", "hello", "isn't a Bottom Time backup"],
    ["other JSON", "[1]", "isn't a Bottom Time backup"],
    ["nothing", "null", "isn't a Bottom Time backup"],
    ["a cut-off file", writeBackup(dives, [], [], new Date(0)).slice(0, -20), "damaged"],
    ["no version", '{"format":"bottom-time-backup"}', "damaged"],
    [
      "something it doesn't know",
      '{"format":"bottom-time-backup","version":1,"exportedAt":"","dives":[],"photos":[]}',
      "damaged",
    ],
    [
      "a dive that would hide a page",
      writeBackup([{ id: "new", version: 1, fields: {}, sources: [] }], [], [], new Date(0)),
      "dive 1",
    ],
    [
      "a dive that couldn't be edited",
      writeBackup([{ id: "a", version: 1e15, fields: {}, sources: [] }], [], [], new Date(0)),
      "dive 1",
    ],
    ["a later version", '{"format":"bottom-time-backup","version":8}', "newer"],
    [
      "a dive that can't be right",
      writeBackup(
        [
          { id: "a", version: 1, fields: {}, sources: [] },
          { id: "b", version: 1, fields: { maxDepthMeters: -1 }, sources: [] },
        ],
        [],
        [],
        new Date(0),
      ),
      "dive 2 can't be read",
    ],
  ])("explains %s", (_, text, problem) => {
    expect(readBackup(text)).toEqual({ problem: expect.stringContaining(problem) });
  });

  it("sends every dive once, few enough at a time", () => {
    const small = Array.from({ length: 1000 }, (_, index) => ({
      id: `small-${index}`,
      version: 1,
      fields: { notes: "Drift along the wall" },
      sources: [],
    }));
    const long = { id: "long", version: 1, fields: { notes: "x".repeat(100_000) }, sources: [] };
    const all = [...small.slice(0, 500), long, ...small.slice(500)];
    const pieces = inPieces(all);
    expect(pieces.flat()).toEqual(all);
    expect(pieces.filter((piece) => JSON.stringify(piece).length > 25_000)).toEqual([[long]]);
    expect(pieces.length).toBeLessThan(10);
    expect(inPieces([])).toEqual([]);
  });

  it("refuses what would keep the log from opening, or a backup from being made", () => {
    const source = { id: "s", kind: "ssi", key: "k", fields: {}, files: { original: "H4sI" } };
    const dive = { id: "d", version: 1, fields: {}, sources: [source] };
    const long = { notes: "x".repeat(300_000) };
    expect(savedDiveSchema.safeParse(dive).success).toBe(true);
    for (const wrong of [
      { ...dive, fields: long },
      { ...dive, sources: [{ ...source, fields: long }] },
      { ...dive, sources: [{ ...source, files: { original: "" } }] },
      { ...dive, sources: Array(6).fill(source) },
    ]) {
      expect(savedDiveSchema.safeParse(wrong).success).toBe(false);
    }
  });
});
