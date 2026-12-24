import { describe, expect, it } from "vitest";
import { formatDate, formatOffset } from "./dates";
import type { Dive, DiveFields } from "./dive";
import { oldestFirst, placesOf, search, totalsOf } from "./logbook";

const dive = (id: string, fields: DiveFields = {}): Dive => ({
  id,
  version: 1,
  stored: { id, version: 1, fields, sources: [] },
  ...fields,
});
const ids = (dives: Dive[]) => dives.map(({ id }) => id).join(" ");

describe("the dive list", () => {
  it("sorts partial and missing dates", () => {
    const dives = [
      dive("late", { date: "2014-06-03", entryTime: "14:00" }),
      dive("year", { date: "2014" }),
      dive("year-timed", { date: "2014", entryTime: "14:00" }),
      dive("none"),
      dive("early", { date: "2014-06-03", entryTime: "09:00" }),
      dive("month", { date: "2014-06" }),
      dive("untimed", { date: "2014-06-03" }),
      dive("before", { date: "2013-12-31" }),
      dive("none-too"),
    ];
    expect(ids(oldestFirst(dives))).toBe(
      "none none-too before year year-timed month untimed early late",
    );
  });

  it("finds dives by any words, whatever the accents or capitals", () => {
    const dives = [
      dive("a", { siteName: "Ñandú Reef", country: "México", date: "2014-06" }),
      dive("b", { siteName: "Salt Pier", wildlife: [{ name: "Seahorse" }], buddies: ["Someone"] }),
      dive("c"),
      dive("d", { purpose: "training", course: "Rescue Diver" }),
      dive("e", { purpose: "fun" }),
    ];
    expect(ids(search(dives, "training"))).toBe("d");
    expect(ids(search(dives, "rescue"))).toBe("d");
    expect(ids(search(dives, "fun"))).toBe("");
    expect(ids(search(dives, "nandu MEXICO"))).toBe("a");
    expect(ids(search(dives, "2014"))).toBe("a");
    expect(ids(search(dives, "Jun 2014"))).toBe("a");
    expect(ids(search(dives, "seahorse some"))).toBe("b");
    expect(ids(search(dives, "seahorse reef"))).toBe("");
    expect(ids(search(dives, "undefined"))).toBe("");
    expect(ids(search(dives, "false"))).toBe("");
    expect(ids(search(dives, "  "))).toBe("a b c d e");
  });

  it("lists places once, most recent first", () => {
    expect(
      placesOf([
        dive("1", { place: "Gozo", country: "Malta" }),
        dive("2"),
        dive("3", { country: "Iceland" }),
        dive("4", { place: "Gozo" }),
      ]),
    ).toEqual(["Gozo", "Iceland"]);
  });

  it("adds up only what is known", () => {
    expect(totalsOf([dive("1"), dive("2")])).toEqual({
      durationSeconds: undefined,
      timed: 0,
      maxDepthMeters: undefined,
      countries: 0,
    });
    expect(
      totalsOf([
        dive("1", { durationSeconds: 3000, country: "Malta" }),
        dive("2", { durationSeconds: 1200, maxDepthMeters: 0, country: "malta" }),
        dive("3", { maxDepthMeters: 31.2 }),
      ]),
    ).toEqual({ durationSeconds: 4200, timed: 2, maxDepthMeters: 31.2, countries: 1 });
  });
});

describe("formatDate", () => {
  it.each([
    ["2014", "2014", "2014"],
    ["2014-06", "Jun 2014", "June 2014"],
    ["2014-06-03", "3 Jun 2014", "3 June 2014"],
  ])("shows %s as precisely as it is known", (date, short, long) => {
    expect(formatDate(date)).toBe(short);
    expect(formatDate(date, "long")).toBe(long);
  });
});

describe("formatOffset", () => {
  it.each([
    [0, "UTC"],
    [-240, "UTC−4"],
    [345, "UTC+5:45"],
    [-30, "UTC−0:30"],
  ])("shows %s", (minutes, shown) => expect(formatOffset(minutes)).toBe(shown));
});
