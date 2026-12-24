import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { logbook } from "../../fixtures/logbook";
import { readFile } from "./read";
import { carriersOf, withOthers } from "./source";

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

  it("reads every field, in our units", () => {
    const all = {
      nr: 7,
      dive_sites_id: 9004,
      date: "2016-09-18",
      entry_time: "08:45",
      divetime: 44,
      depth_m: 29.6,
      avg_depth_m: 15.2,
      watertemp_c: 26,
      watertemp_max_c: 27,
      weight_kg: 5,
      var_tanktype_id: 20,
      tank_vol_l: 12,
      ean: true,
      ean_percent: 32,
      pressure_start_bar: 205,
      pressure_end_bar: 60,
      divecenter_confirmed_name: "Made Up Divers",
      comment: "Trucks and boots",
      animal_ids: [9103],
    };
    expect(changed(all)?.source).toEqual({
      kind: "ssi",
      key: "2016-09-18 08:45",
      fields: {
        diveNumber: 7,
        date: "2016-09-18",
        entryTime: "08:45",
        siteName: "SS Thistlegorm",
        durationSeconds: 2640,
        maxDepthMeters: 29.6,
        avgDepthMeters: 15.2,
        minWaterTempCelsius: 26,
        maxWaterTempCelsius: 27,
        weightKilograms: 5,
        tanks: [
          {
            volumeLiters: 12,
            material: "aluminium",
            oxygenPercent: 32,
            startBar: 205,
            endBar: 60,
          },
        ],
        diveCenter: "Made Up Divers",
        notes: "Trucks and boots",
        wildlife: [{ name: expect.stringMatching(/^[A-Z]/) }],
      },
    });
  });

  it("knows a dive without a time again after SSI has renumbered it", () => {
    const keys = (dives: Record<string, unknown>[]) => {
      const file = JSON.parse(content);
      file.responses.get_divelog.logbook_details = dives;
      return read(JSON.stringify(file)).map(({ source }) => source.key);
    };
    const dive = (nr: number, depth: number) => ({
      odin_user_log_date: "2009-07-01",
      odin_user_log_nr: nr,
      odin_user_log_depth_m: depth,
    });
    const [old] = keys([dive(5, 12)]);
    const [added, moved] = keys([dive(5, 30), dive(6, 12)]);
    expect(moved).toBe(old);
    expect(added).not.toBe(old);

    const about = { ...dive(5, 12), odin_user_log_dive_sites_id: 9004, odin_user_log_divetime: 40 };
    const others = [{ odin_user_log_dive_sites_id: 9007 }, { odin_user_log_divetime: 50 }];
    const different = [about, ...others.map((other) => ({ ...about, ...other }))];
    expect(new Set(different.flatMap((one) => keys([one]))).size).toBe(3);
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
    const found = changed({ something_new: 5, animal_ids: [9101] });
    expect(JSON.parse(found?.original ?? "")).toMatchObject({
      dive: { odin_user_log_something_new: 5 },
      site: { odin_dive_sites_name: "Blue Corner" },
      animals: [{ title_key: "green_turtle" }],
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
        entry_time: "00:00:00",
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
    const { fields } =
      changed({
        depth_m: "24.1",
        date: "2014-05-03 00:00:00",
        entry_time: "09:30:00",
        comment: " Sharks \n",
      })?.source ?? {};
    expect(fields).toMatchObject({
      maxDepthMeters: 24.1,
      date: "2014-05-03",
      entryTime: "09:30",
      notes: "Sharks",
    });
  });

  describe("what it doesn't know", () => {
    /** What is kept beside the dives after changing the answers. */
    const others = (change: (responses: ReturnType<typeof JSON.parse>) => void) => {
      const file = JSON.parse(content);
      change(file.responses);
      const found = read(JSON.stringify(file));
      expect(found).toHaveLength(made.length);
      return JSON.parse(found[0]?.others ?? "null");
    };

    it("is nothing in an export of the usual form", () => {
      expect(others(() => {})).toBeNull();
    });

    it("includes other lists, answers and entries", () => {
      const kept = others((responses) => {
        responses.get_divelog.logbook_buddies = [{ id: 4 }];
        responses.get_divelog.logbook_details.push("odd");
        responses.get_wildlife_vars.version = 3;
        responses.get_wildlife_vars.wildlife.plant = [{ id: 5 }];
        responses.get_gear = { id: 6 };
      });
      expect(kept).toEqual({
        get_divelog: { logbook_buddies: [{ id: 4 }], logbook_details: ["odd"] },
        get_wildlife_vars: { version: 3, wildlife: { plant: [{ id: 5 }] } },
        get_gear: { id: 6 },
      });
    });

    it("includes what has another form than expected", () => {
      const sites = others(({ get_divelog }) => {
        get_divelog.logbook_sites = { 9004: "Thistlegorm" };
      });
      expect(sites).toEqual({ get_divelog: { logbook_sites: { 9004: "Thistlegorm" } } });
      const animals = others(({ get_wildlife_vars }) => {
        get_wildlife_vars.wildlife = [{ id: 1 }];
      });
      expect(animals).toEqual({ get_wildlife_vars: { wildlife: [{ id: 1 }] } });
    });

    it("is saved once, with the smallest of the dives that are added", () => {
      const file = JSON.parse(content);
      file.responses.get_divelog.logbook_buddies = [{ id: 4 }];
      const [, second, third] = read(JSON.stringify(file));
      if (!second || !third) throw new Error("Too few dives");
      const large = { ...second, original: JSON.stringify({ notes: "x".repeat(10_000) }) };
      expect(carriersOf([large, third])).toEqual([third]);
      expect(JSON.parse(withOthers(third))).toEqual({
        ...JSON.parse(third.original),
        others: { get_divelog: { logbook_buddies: [{ id: 4 }] } },
      });
    });
  });

  it("loses only the odd part of a tank", () => {
    const tank = { tank_vol_l: 80, var_tanktype_id: 20, pressure_start_bar: 200 };
    const { fields } = changed(tank)?.source ?? {};
    expect(fields?.tanks).toEqual([{ material: "aluminium", startBar: 200 }]);
  });

  it("reads the gas only when the dive is ticked as nitrox, however that is written", () => {
    const oxygen = (ean: unknown) =>
      changed({ ean, ean_percent: "32" })?.source.fields.tanks?.[0]?.oxygenPercent;
    expect([true, 1, "1"].map(oxygen)).toEqual([32, 32, 32]);
    expect([false, 0, "0", null, ""].map(oxygen)).toEqual(Array(5).fill(undefined));
  });

  it("makes no names of ids that aren't plain values", () => {
    const { fields } = changed({ animal_ids: [{ id: 9101 }, null, "9101"] })?.source ?? {};
    expect(fields?.wildlife).toEqual([{ name: "Green turtle" }]);
  });

  it("isn't stopped by values of the wrong kind", () => {
    const odd = { toString: 1, valueOf: 1 };
    const found = changed({ dive_sites_id: odd, nr: odd, animal_ids: [odd], var_tanktype_id: odd });
    expect(found?.source.fields.maxDepthMeters).toBeGreaterThan(0);
  });

  it("refuses files made to fill up the memory", () => {
    const deep = content.replace(
      '"logbook_details": [',
      `$&{"x":${"[".repeat(9999)}${"]".repeat(9999)}},`,
    );
    expect(deep).not.toBe(content);
    expect(readFile(deep)).toEqual({ problem: expect.stringContaining("damaged") });
    const file = JSON.parse(content);
    const log = file.responses.get_divelog;
    log.logbook_sites = [{ odin_dive_sites_id: 1, x: "x".repeat(1_000_000) }];
    log.logbook_details = Array(101).fill({ odin_user_log_dive_sites_id: 1 });
    expect(readFile(JSON.stringify(file))).toEqual({
      problem: expect.stringContaining("too large"),
    });
  });

  it("explains an export it can't use", () => {
    const start = '{"format":"bottom-time-ssi-export"';
    expect(readFile(`${start}}`)).toEqual({ problem: expect.stringContaining("damaged") });
    const empty = `${start},"responses":{"get_divelog":{"logbook_details":[]}}}`;
    expect(readFile(empty)).toEqual({ problem: expect.stringContaining("no dives") });
  });
});
