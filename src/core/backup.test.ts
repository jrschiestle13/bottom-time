import { describe, expect, it } from "vitest";
import { logbook } from "../../fixtures/logbook";
import { inPieces, readBackup, writeBackup } from "./backup";
import { diveFieldsSchema } from "./dive";
import { fieldsOf } from "./draft";

const dives = logbook.map(({ dive }, index) => ({
  ...dive,
  // The one field that no made-up dive has.
  ...(index === 0 && { guide: "Made-up Guide" }),
  id: `dive-${index}`,
  version: index + 1,
}));

describe("backup", () => {
  it("reads back exactly what it wrote", () => {
    const covered = new Set(dives.flatMap((dive) => Object.keys(fieldsOf(dive))));
    expect([...covered].sort()).toEqual(Object.keys(diveFieldsSchema.shape).sort());
    expect(readBackup(writeBackup(dives, new Date(0)))).toEqual({
      dives: dives.map((dive) => ({
        id: dive.id,
        version: dive.version,
        fields: fieldsOf(dive),
      })),
    });
    expect(readBackup(writeBackup([], new Date(0)))).toEqual({ dives: [] });
  });

  it.each([
    ["something else", "hello", "isn't a Bottom Time backup"],
    ["other JSON", "[1]", "isn't a Bottom Time backup"],
    ["nothing", "null", "isn't a Bottom Time backup"],
    ["a cut-off file", writeBackup(dives, new Date(0)).slice(0, -20), "damaged"],
    ["no version", '{"format":"bottom-time-backup"}', "damaged"],
    [
      "something it doesn't know",
      '{"format":"bottom-time-backup","version":1,"exportedAt":"","dives":[],"photos":[]}',
      "damaged",
    ],
    [
      "a dive that would hide a page",
      writeBackup([{ id: "new", version: 1 }], new Date(0)),
      "dive 1",
    ],
    [
      "a dive that couldn't be edited",
      writeBackup([{ id: "a", version: 1e15 }], new Date(0)),
      "dive 1",
    ],
    ["a later version", '{"format":"bottom-time-backup","version":2}', "newer"],
    [
      "a dive that can't be right",
      writeBackup(
        [
          { id: "a", version: 1 },
          { id: "b", version: 1, maxDepthMeters: -1 },
        ],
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
    }));
    const long = { id: "long", version: 1, fields: { notes: "x".repeat(100_000) } };
    const all = [...small.slice(0, 500), long, ...small.slice(500)];
    const pieces = inPieces(all);
    expect(pieces.flat()).toEqual(all);
    expect(pieces.filter((piece) => JSON.stringify(piece).length > 25_000)).toEqual([[long]]);
    expect(pieces.length).toBeLessThan(10);
    expect(inPieces([])).toEqual([]);
  });
});
