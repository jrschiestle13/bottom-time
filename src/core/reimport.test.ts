import { describe, expect, it } from "vitest";
import type { DiveFields } from "./dive";
import { countedKey, lacks, matchImports, maybeMissing } from "./reimport";
import type { Found, Source } from "./source";

const FORMER = "2009-07-01 09:15";
const found = (key: string, count: number, fields: DiveFields = {}): Found => ({
  source: { kind: "ssi", key, fields },
  series: {},
  original: "{}",
  formerKey: countedKey(FORMER, count),
});
const old = (id: string, key: string, fields: DiveFields = {}): Source => ({
  id,
  kind: "ssi",
  key,
  fields,
});
const shallow = { maxDepthMeters: 12 };
const deep = { maxDepthMeters: 30 };

/** The key of each dive in the file, and the id of its import. */
const pairs = (files: Found[], log: Source[]) =>
  Object.fromEntries(
    [...matchImports(files, log)].map(([{ source }, match]) => [
      source.key,
      match === "unsure" ? match : match.before.id,
    ]),
  );

describe("finding the import of a dive in a file", () => {
  it("goes by the key, and says whether anything is new", () => {
    const [same, other] = [found("76", 1, shallow), found("77", 1, deep)];
    const log = [old("a", "76", shallow), old("b", "77", { ...deep, notes: "Mantas" })];
    const matches = matchImports([same, other], log);
    expect(matches.get(same)).toMatchObject({ isCurrent: true, lacksSome: false });
    expect(matches.get(other)).toMatchObject({ isCurrent: false, lacksSome: true });
    expect(pairs([found("78", 1)], log)).toEqual({});
  });

  it("finds one that an earlier version knew by its date and time, also if it was corrected since", () => {
    expect(pairs([found("76", 1, deep)], [old("a", FORMER, shallow)])).toEqual({ 76: "a" });
  });

  it("tells dives at the same time apart by what is known of them, and not by their order", () => {
    const log = [old("a", FORMER, deep), old("b", countedKey(FORMER, 2), shallow)];
    const files = [found("76", 1, shallow), found("77", 2, deep)];
    expect(pairs(files, log)).toEqual({ 76: "b", 77: "a" });
    // One more than there was.
    const more = [found("80", 1, { maxDepthMeters: 5 }), ...files];
    expect(pairs(more, log)).toEqual({ 76: "b", 77: "a" });
  });

  it("never guesses", () => {
    // Which of the two was imported can't be known, whatever the order.
    const files = [found("80", 1, shallow), found("76", 2, shallow)];
    expect(pairs(files, [old("a", FORMER, shallow)])).toEqual({ 76: "unsure", 80: "unsure" });
    const second = [old("a", countedKey(FORMER, 2))];
    expect(pairs([found("76", 1), found("77", 2)], second)).toEqual({ 76: "unsure", 77: "unsure" });
    // Gone from SSI since, or not: one of two.
    const log = [old("a", FORMER), old("b", countedKey(FORMER, 2))];
    expect(pairs([found("77", 1)], log)).toEqual({ 77: "unsure" });
  });

  it("asks when an old import is left that may be a dive that was corrected since", () => {
    const file = { ...found("76", 1, deep), formerKey: "2009-07-02 5 30 40" };
    for (const key of ["2009-07-02 5 12 40", "2009-07-01 09:15", "? 5 30 40", "2009 ? 12 ?"]) {
      expect(pairs([file], [old("a", key, shallow)])).toEqual({ 76: "unsure" });
    }
    // Known by its id, so it is another dive.
    expect(pairs([file], [old("a", "75", shallow)])).toEqual({});
    // Explained by a dive in the file.
    const other = found("77", 1, shallow);
    expect(pairs([file, other], [old("a", FORMER, shallow)])).toEqual({ 77: "a" });
  });

  it("never asks about a dive from a watch", () => {
    const watch: Found = {
      source: { kind: "suunto", key: "9 1", fields: {} },
      series: {},
      original: "",
    };
    expect(pairs([watch], [old("a", FORMER)])).toEqual({});
  });

  it("knows dives without an id again if nothing changed, and never by their order", () => {
    const [one, two] = [FORMER, countedKey(FORMER, 2)];
    const noId = (key: string, fields: DiveFields): Found => ({
      ...found(key, 1, fields),
      formerKey: undefined,
    });
    const log = [old("a", one, shallow), old("b", two, deep)];
    expect(pairs([noId(one, shallow), noId(two, deep)], log)).toEqual({ [one]: "a", [two]: "b" });
    expect(pairs([noId(one, deep), noId(two, shallow)], log)).toEqual({ [one]: "b", [two]: "a" });
    expect(pairs([noId(one, {}), noId(two, {})], [old("a", one), old("b", two)])).toEqual({
      [one]: "a",
      [two]: "b",
    });
  });

  it("is doubtful when only the time says that it is the same dive", () => {
    const doubt = (file: Found, log: Source[]) => {
      const match = matchImports([file], log).get(file);
      return match !== "unsure" && match?.isDoubtful;
    };
    expect(doubt(found("76", 1, deep), [old("a", FORMER, shallow)])).toBe(true);
    expect(doubt(found("76", 1, deep), [old("a", FORMER, deep)])).toBe(false);
    expect(doubt(found("76", 1), [old("a", FORMER)])).toBe(false);
    expect(doubt(found("77", 1, { notes: "B" }), [old("a", FORMER, { notes: "A" })])).toBe(true);
    expect(doubt(found("76", 1, deep), [old("a", "76", shallow)])).toBe(false);
    // Without an id at SSI, the time and its order are all there is.
    const { formerKey: _, ...noId } = found(FORMER, 1, deep);
    expect(doubt(noId, [old("a", FORMER, shallow)])).toBe(true);
  });

  it("asks when another dive of the day may as well be the one", () => {
    const at = (key: string, time: string, fields: DiveFields): Found => ({
      ...found(key, 1, { date: "2009-07-01", ...fields }),
      formerKey: `2009-07-01 ${time}`,
    });
    const log = [old("a", FORMER, { date: "2009-07-01", ...deep })];
    // Either was there before, and the time of the other one is new or corrected.
    const [one, two] = [at("76", "09:15", deep), at("77", "11:00", deep)];
    const matches = matchImports([one, two], log);
    expect(matches.get(one)).toMatchObject({ isDoubtful: true });
    expect(matches.get(two)).toBe("unsure");
    // Not like it, or with an import of its own.
    const other = at("77", "11:00", shallow);
    expect(matchImports([one, other], log).get(one)).toMatchObject({ isDoubtful: false });
    expect(matchImports([one, other], log).get(other)).toBeUndefined();
    const both = [...log, old("b", "2009-07-01 11:00", { date: "2009-07-01", ...deep })];
    expect(matchImports([one, two], both).get(one)).toMatchObject({ isDoubtful: false });
  });

  it("copes with thousands of dives at different times", () => {
    const many = Array.from({ length: 5000 }, (_, i) => i);
    const files = many.map((i) => ({ ...found(`${i}`, 1, shallow), formerKey: `? ? ${i} ?` }));
    const log = many.map((i) => old(`${i}`, `? ? ${i} ?`, shallow));
    const started = performance.now();
    expect(matchImports(files, log).size).toBe(5000);
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("copes with thousands of dives at the same time", () => {
    const many = Array.from({ length: 5000 }, (_, i) =>
      found(`${i}`, i + 1, { maxDepthMeters: i }),
    );
    const started = performance.now();
    expect(matchImports(many, [old("a", FORMER, shallow)]).get(many[12] as Found)).toMatchObject({
      isDoubtful: false,
    });
    expect(performance.now() - started).toBeLessThan(1000);
  });

  it("leaves an import to the dive that has its key", () => {
    const log = [old("a", "76", shallow)];
    expect(pairs([found("80", 1, shallow), found("76", 2, shallow)], log)).toEqual({ 76: "a" });
  });

  it("sees when something would be lost, however deep inside", () => {
    expect(lacks({ tanks: [{ startBar: 200 }] }, { tanks: [{ startBar: 190, endBar: 50 }] })).toBe(
      false,
    );
    expect(lacks({ tanks: [{ startBar: 200 }] }, { tanks: [{ endBar: 50 }] })).toBe(true);
    expect(lacks({ buddies: ["Ann", "Bo"] }, { buddies: ["Ann"] })).toBe(true);
  });
});

describe("maybeMissing", () => {
  const saved = (id: string, ...sources: Source[]) => ({
    id,
    version: 1,
    fields: {},
    sources: sources.map((source) => ({ ...source, files: { original: "H4sI" } })),
  });
  const logged = (id: string, ...sources: Source[]) => ({ id, version: 1, fields: {}, sources });
  const missing = (dives: ReturnType<typeof saved>[], log: ReturnType<typeof logged>[]) =>
    maybeMissing(dives, log).map(({ id }) => id);
  const second = countedKey(FORMER, 2);

  it("finds a deleted dive whose key another one has now", () => {
    const backup = [saved("a", old("a1", FORMER, deep)), saved("b", old("b1", second, shallow))];
    expect(missing(backup, [logged("b", old("b2", FORMER, shallow))])).toEqual(["a"]);
    // Also if the two can't be told apart.
    const alike = [saved("a", old("a1", FORMER)), saved("b", old("b1", second))];
    expect(missing(alike, [logged("b", old("b2", FORMER))])).toEqual(["a"]);
  });

  it("leaves out what is in the log under another id, or part of another dive", () => {
    const backup = [saved("a", old("a1", FORMER, deep))];
    expect(missing(backup, [logged("new", old("n1", FORMER, deep))])).toEqual([]);
    const part = { id: "a", fields: {}, sources: ["a1"], filled: [] };
    const whole = { ...logged("whole", old("a1", FORMER, shallow)), fields: { combined: [part] } };
    expect(missing(backup, [whole])).toEqual([]);
    // Typed by hand, and combined with it since then.
    const byHand = logged("hand", old("n1", FORMER, deep));
    expect(missing([saved("hand"), ...backup], [byHand])).toEqual([]);
    // With SSI's id there is no doubt.
    expect(missing([saved("a", old("a1", "76", deep))], [logged("b", old("b1", "76"))])).toEqual(
      [],
    );
  });
});
