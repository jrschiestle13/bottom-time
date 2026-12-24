import { describe, expect, it } from "vitest";
import { logbook } from "../../fixtures/logbook";
import { readBackup, writeBackup } from "./backup";
import { fieldsOf } from "./draft";

const dives = logbook.map(({ dive }, index) => ({
  ...dive,
  id: `dive-${index}`,
  version: index + 1,
}));

describe("backup", () => {
  it("reads back exactly what it wrote", () => {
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
});
