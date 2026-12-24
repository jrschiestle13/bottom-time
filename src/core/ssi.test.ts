import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { logbook } from "../../fixtures/logbook";
import { readFile } from "./read";

const content = readFileSync("fixtures/ssi/export.json", "utf8");
const made = logbook.filter(({ ssi }) => ssi);

function read(text: string) {
  const result = readFile(text);
  if ("problem" in result) throw new Error(result.problem);
  return result.found;
}

/** The made-up export with only the second dive in it, and something about that dive changed. */
function changed(changes: Record<string, unknown>) {
  const file = JSON.parse(content);
  const log = file.responses.get_divelog;
  const values = Object.entries(changes).map(([key, value]) => [`odin_user_log_${key}`, value]);
  log.logbook_details = [{ ...log.logbook_details[1], ...Object.fromEntries(values) }];
  return read(JSON.stringify(file))[0];
}

describe("reading an SSI export", () => {
  it("finds every dive with what it was made from", () => {
    const found = read(content);
    expect(found).toHaveLength(made.length);
    found.forEach(({ source: { fields } }, index) => {
      const { dive, ssi } = made[index] ?? {};
      expect(fields.siteName).toBe(ssi?.site ? dive?.siteName : undefined);
      expect(fields.maxDepthMeters).toBe(dive?.maxDepthMeters);
      expect(fields.diveNumber).toBe(index + 1);
      expect(fields.weightKilograms).toBe(ssi?.weightKg);
      expect(fields.diveCenter).toBe(ssi?.center);
      expect(fields.wildlife?.length).toBe(ssi?.animals?.length);
      expect(fields.notes).toBe(dive?.notes);
      expect(fields.tanks?.[0]?.oxygenPercent).toBe(ssi?.gas?.oxygenPercent);
      if (!ssi?.minutesLate) {
        expect([fields.date, fields.entryTime]).toEqual([dive?.date, dive?.entryTime]);
      }
      // SSI has no time zone, so there is none to show.
      expect(fields.utcOffsetMinutes).toBeUndefined();
    });
    expect(new Set(found.map(({ source }) => source.key)).size).toBe(found.length);
  });

  it("keeps old dives apart that have nothing to tell them apart", () => {
    const file = JSON.parse(content);
    const log = file.responses.get_divelog;
    log.logbook_details = Array(3).fill({ odin_user_log_date: "2009-07-01" });
    const keys = read(JSON.stringify(file)).map(({ source }) => source.key);
    expect(new Set(keys).size).toBe(3);
    expect(read(JSON.stringify(file)).map(({ source }) => source.key)).toEqual(keys);
  });

  it("turns SSI's numbers into words", () => {
    const { fields } = changed({ animal_ids: [9101, 77], var_tanktype_id: 19 })?.source ?? {};
    expect(fields?.wildlife).toEqual([{ name: "Green turtle" }, { name: "SSI animal 77" }]);
    expect(fields?.tanks).toEqual([{ material: "steel" }]);
  });

  it("keeps what it can't read yet, only for the dive it belongs to", () => {
    const found = changed({ something_new: 5 });
    expect(JSON.parse(found?.original ?? "")).toMatchObject({
      dive: { odin_user_log_something_new: 5 },
      site: { odin_dive_sites_name: "Blue Corner" },
    });
    expect(found?.original).not.toContain("German Channel");
  });

  it("doesn't take a zero, a blank or nonsense for something that was recorded", () => {
    const { fields } =
      changed({
        divetime: 0,
        depth_m: "0",
        watertemp_c: 0,
        watertemp_max_c: "warm",
        entry_time: "",
        date: "0000-00-00",
        comment: "  ",
        animal_ids: null,
        dive_sites_id: 0,
        ean: true,
        ean_percent: 0,
      })?.source ?? {};
    expect(fields).toEqual({ diveNumber: 2 });
  });

  it("reads numbers written as text, and a time with seconds", () => {
    const { fields } = changed({ depth_m: "24.1", entry_time: "09:30:00" })?.source ?? {};
    expect(fields).toMatchObject({ maxDepthMeters: 24.1, entryTime: "09:30" });
  });

  it("explains an export it can't use", () => {
    const start = '{"format":"bottom-time-ssi-export"';
    expect(readFile(`${start}}`)).toEqual({ problem: expect.stringContaining("damaged") });
    const empty = `${start},"responses":{"get_divelog":{"logbook_details":[]}}}`;
    expect(readFile(empty)).toEqual({ problem: expect.stringContaining("no dives") });
  });
});
