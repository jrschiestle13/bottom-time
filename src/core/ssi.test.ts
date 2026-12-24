import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { logbook } from "../../fixtures/logbook";
import { readFile } from "./read";
import { readSites } from "./sites";
import { carriersOf, type Found, importOf, withOthers } from "./source";
import { countryOf } from "./ssi";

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
      expect(fields.waterType).toBe(dive?.waterType ?? "salt");
      expect(fields.buddies).toEqual(dive?.buddies && ["Made-up Buddy"]);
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
      ean: 1,
      ean_percent: 32,
      pressure_start_bar: 205,
      pressure_end_bar: 60,
      divecenter_confirmed_name: "Made Up Divers",
      comment: "Trucks and boots",
      rating: 4,
      animal_ids: [9103],
    };
    expect(changed(all)?.source).toEqual({
      kind: "ssi",
      key: "9100002",
      fields: {
        diveNumber: 7,
        date: "2016-09-18",
        entryTime: "08:45",
        siteName: "SS Thistlegorm",
        place: "Red Sea",
        country: "Egypt",
        latitude: expect.closeTo(27.8, 0),
        longitude: expect.closeTo(33.9, 0),
        durationSeconds: 2640,
        maxDepthMeters: 29.6,
        avgDepthMeters: 15.2,
        minWaterTempCelsius: 26,
        maxWaterTempCelsius: 27,
        waterType: "salt",
        purpose: "fun",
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
        rating: 4,
        wildlife: [{ name: expect.stringMatching(/^[A-Z]/) }],
      },
    });
  });

  /** One dive as SSI's app really sends it: with an id, a full site, and numbers for what is chosen from a list. */
  const full = (site: Record<string, unknown> = {}, dive: Record<string, unknown> = {}) => {
    const file = JSON.parse(content);
    const log = file.responses.get_divelog;
    const place = {
      odin_dive_sites_name: "Blue Corner",
      odin_dive_sites_lat: 7.13,
      odin_dive_sites_lon: 134.22,
      odin_countries_code_iso: "PW",
      odin_countries: "PALAU",
      odin_dive_sites_meta_country: "Palau",
      odin_dive_sites_meta_region: "Koror",
      odin_dive_sites_meta_area: "",
      odin_dive_sites_regions_name: null,
      odin_dive_sites_areas_name: "undefined",
    };
    log.logbook_sites = [{ odin_dive_sites_id: 9001, ...place, ...site }];
    log.logbook_buddies = [
      {
        id: 71,
        firstname: "Made",
        lastname: "Up",
        email: "made.up@example.com",
        dob: "1990-01-01",
      },
      { id: 72, firstname: "Someone", lastname: null },
    ];
    const chosen = {
      odin_user_log_id: 5001,
      odin_user_log_var_watertype_id: 5,
      odin_user_log_var_entry_id: 22,
      odin_user_log_var_current_id: 7,
      odin_user_log_airtemp_c: 31,
      odin_user_log_vis_m: 18,
      odin_user_log_rating: 5,
      odin_user_log_buddy_ids: [71, 72, 73],
      odin_user_log_gear_details: " Thick made-up suit, blue ",
    };
    log.logbook_details = [{ ...log.logbook_details[1], ...chosen, ...dive }];
    const [found] = read(JSON.stringify(file));
    if (!found) throw new Error("No dive");
    return found;
  };

  it("reads the place, the conditions, the rating and who was there", () => {
    const { source } = full();
    expect(source.key).toBe("5001");
    expect(source.fields).toMatchObject({
      siteName: "Blue Corner",
      place: "Koror",
      country: "Palau",
      latitude: 7.13,
      longitude: 134.22,
      waterType: "salt",
      entryType: "boat",
      current: "light",
      airTempCelsius: 31,
      visibilityMeters: 18,
      rating: 5,
      suit: "Thick made-up suit, blue",
      buddies: ["Made Up", "Someone"],
    });
  });

  it.each([
    ["var_watertype_id", "waterType", { 4: "fresh", 5: "salt", 6: undefined }],
    ["var_divetype_id", "purpose", { 24: "fun", 25: undefined }],
    ["var_entry_id", "entryType", { 21: "shore", 22: "boat", 23: undefined }],
    ["var_current_id", "current", { 6: "none", 7: "light", 8: "strong", 9: undefined }],
    ["var_tanktype_id", "tanks", { 19: [{ material: "steel" }], 20: [{ material: "aluminium" }] }],
  ] as const)("knows what SSI's numbers for %s mean", (name, field, meanings) => {
    for (const [number, meaning] of Object.entries(meanings)) {
      const { fields } = full({}, { [`odin_user_log_${name}`]: Number(number) }).source;
      expect(fields[field]).toEqual(meaning);
    }
  });

  it("doesn't take 0 for SSI's own id", () => {
    expect(full({}, { odin_user_log_id: 0 }).source.key).not.toBe("0");
  });

  it("takes only a suit for a suit", () => {
    const suit = (gear: string) =>
      full({}, { odin_user_log_gear_details: gear }).source.fields.suit;
    for (const gear of ["Green drysuit", "Green shorty", "Green shortie", "7 mm green neoprene"]) {
      expect(suit(gear)).toBe(gear);
    }
    expect(suit("Green long fins")).toBeUndefined();
  });

  it("rounds a position, and leaves it out when half of it can't be right", () => {
    const { latitude } = full({ odin_dive_sites_lat: 1.23456789 }).source.fields;
    expect(latitude).toBe(1.23457);
    const { fields } = full({ odin_dive_sites_lat: 95 }).source;
    expect([fields.latitude, fields.longitude]).toEqual([undefined, undefined]);
  });

  it("keeps a buddy's name, and none of their contact details, in whatever form they come", () => {
    const { original, others } = full();
    expect(original).toContain("Someone");
    expect(`${original}${others}`).not.toMatch(/made\.up@example\.com|1990-01-01/);

    const file = JSON.parse(content);
    file.responses.get_divelog.logbook_buddies = { 71: { email: "made.up@example.com" } };
    expect(JSON.stringify(read(JSON.stringify(file)))).not.toContain("made.up@example.com");
  });

  it("takes the closest name for where a site is, and the country by its code", () => {
    const area = { odin_dive_sites_meta_area: "Rock Islands" };
    const region = { odin_dive_sites_regions_name: "Koror" };
    expect(full({ ...area, ...region }).source.fields.place).toBe("Koror");
    expect(full(area).source.fields.place).toBe("Rock Islands");
    const { fields } = full({
      odin_dive_sites_areas_name: "Peleliu",
      odin_dive_sites_regions_name: "Palau",
      odin_dive_sites_meta_country: "PALAU",
    }).source;
    expect([fields.place, fields.country]).toEqual(["Peleliu", "Palau"]);
    const unknown = full({ odin_countries_code_iso: "ZZ", odin_dive_sites_meta_country: "Palau" });
    expect(unknown.source.fields.country).toBe("Palau");
  });

  it("says nothing about a place, a choice or a rating that isn't given", () => {
    const { fields } = full(
      { odin_dive_sites_lat: 0, odin_dive_sites_lon: 0 },
      {
        odin_user_log_rating: 0,
        odin_user_log_var_watertype_id: null,
        odin_user_log_var_entry_id: 99,
        odin_user_log_var_current_id: null,
        odin_user_log_gear_details: "My own regulator",
        odin_user_log_buddy_ids: [73],
      },
    ).source;
    const absent = "latitude longitude rating waterType entryType current suit buddies";
    for (const key of absent.split(" ")) expect(fields).not.toHaveProperty(key);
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

  it("says what an earlier version called a dive, which went by its date and time", () => {
    const file = JSON.parse(content);
    const log = file.responses.get_divelog;
    const dive = { odin_user_log_date: "2009-07-01", odin_user_log_entry_time: "09:15:00" };
    log.logbook_details = [76, 77].map((id) => ({ ...dive, odin_user_log_id: id }));
    const found = read(JSON.stringify(file));
    expect(found.map(({ source }) => source.key)).toEqual(["76", "77"]);
    // Two at the same time were told apart by their order.
    const former = ["2009-07-01 09:15", "2009-07-01 09:15 again 2"];
    expect(found.map(({ formerKey }) => formerKey)).toEqual(former);

    // In the log from before, under those keys and in another order.
    const depths = [{ maxDepthMeters: 12 }, { maxDepthMeters: 30 }];
    const logged = former.map((key, index) => ({
      id: String(index),
      kind: "ssi" as const,
      key,
      fields: depths[1 - index] ?? {},
    }));
    const now = found.map((one, index) => ({
      ...one,
      source: { ...one.source, fields: { ...one.source.fields, ...depths[index] } },
    }));
    const matched = now.map((one) => importOf(one, logged));
    expect(matched).toMatchObject([
      { id: "1", isCurrent: false },
      { id: "0", isCurrent: false },
    ]);
    // A new dive at that time is none of them.
    const other = { ...now[0], source: { ...now[0]?.source, fields: { maxDepthMeters: 5 } } };
    expect(importOf(other as Found, logged)).toBeUndefined();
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
        var_divetype_id: 0,
        var_watertype_id: 0,
        rating: 0,
        ean: 1,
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

    /** Only what SSI adds up itself, and the groups that it sorts the animals into. */
    const usual = others(() => {});

    it("includes no dives, sites, buddies or animals", () => {
      expect(usual).toMatchObject({ get_divelog: { logbook_stats: { info: "Made up." } } });
      for (const list of ["logbook_details", "logbook_sites", "logbook_buddies"]) {
        expect(usual.get_divelog).not.toHaveProperty(list);
      }
      expect(Object.keys(usual.get_wildlife_vars.wildlife)).toEqual(["group"]);
    });

    it("includes other lists, answers and entries", () => {
      const kept = others((responses) => {
        responses.get_divelog.logbook_stats = { id: 4 };
        responses.get_divelog.logbook_details.push("odd");
        responses.get_wildlife_vars.version = 3;
        responses.get_wildlife_vars.wildlife.plant = [{ id: 5 }];
        responses.get_gear = { id: 6 };
      });
      const { group } = usual.get_wildlife_vars.wildlife;
      expect(kept).toEqual({
        get_divelog: { ...usual.get_divelog, logbook_stats: { id: 4 }, logbook_details: ["odd"] },
        get_wildlife_vars: { version: 3, wildlife: { group, plant: [{ id: 5 }] } },
        get_gear: { id: 6 },
      });
    });

    it("includes what has another form than expected", () => {
      const sites = others(({ get_divelog }) => {
        get_divelog.logbook_sites = { 9004: "Thistlegorm" };
      });
      expect(sites.get_divelog.logbook_sites).toEqual({ 9004: "Thistlegorm" });
      const animals = others(({ get_wildlife_vars }) => {
        get_wildlife_vars.wildlife = [{ id: 1 }];
      });
      expect(animals.get_wildlife_vars).toEqual({ wildlife: [{ id: 1 }] });
    });

    it("is saved once, with the smallest of the dives that are added", () => {
      const file = JSON.parse(content);
      file.responses.get_divelog.logbook_stats = { id: 4 };
      const [, second, third] = read(JSON.stringify(file));
      if (!second || !third) throw new Error("Too few dives");
      const large = { ...second, original: JSON.stringify({ notes: "x".repeat(100_000) }) };
      expect(carriersOf([large, third])).toEqual([third]);
      expect(JSON.parse(withOthers(third))).toEqual({
        ...JSON.parse(third.original),
        others: { ...usual, get_divelog: { ...usual.get_divelog, logbook_stats: { id: 4 } } },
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

  it("gives each country the name it has in the database of dive sites", () => {
    const letters = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
    const names = letters.flatMap((one) => letters.map((two) => countryOf(one + two)));
    const sites = readSites(readFileSync("data/dive-sites/sites.tsv", "utf8"));
    const countries = new Set(sites.flatMap(({ country }) => country ?? []));
    expect(countries.size).toBeGreaterThan(80);
    expect([...countries].filter((country) => !names.includes(country))).toEqual([]);
    expect(["CZ", "LC", "MM", "TR", "VC"].map(countryOf)).toEqual([
      "Czech Republic",
      "Saint Lucia",
      "Myanmar",
      "Turkey",
      "Saint Vincent and the Grenadines",
    ]);
  });
});
