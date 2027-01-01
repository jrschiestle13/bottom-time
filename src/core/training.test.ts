import { describe, expect, it } from "vitest";
import { findCourse, isSameCourse, suggestCourses } from "./courses";
import { formatDays } from "./dates";
import type { Dive, DiveFields } from "./dive";
import {
  calendarOf,
  changeEntry,
  daysUntil,
  divesFor,
  endOf,
  linkOf,
  progressOf,
  sortTraining,
  type TrainingEntry,
  tickStep,
  unlistedCourses,
} from "./training";
import { textsOf, toEntry } from "./training-draft";

const TODAY = "2026-08-15";
const entry = (id: string, fields: Partial<TrainingEntry> = {}): TrainingEntry => ({
  id,
  kind: "earned",
  ...fields,
});
const dive = (id: string, fields: DiveFields): Dive => ({
  ...fields,
  id,
  version: 1,
  stored: { id, version: 1, fields, sources: [] },
});
const ids = (list: { id: string }[]) => list.map(({ id }) => id);

describe("courses", () => {
  it.each([
    ["Deep Diver", "deep diving", true],
    ["Rescue", "PADI Rescue Diver course", true],
    ["Nitrox", "Enriched Air Diver", true],
    ["Enriched Air Nitrox", "Enriched Air Diver", true],
    ["Open Water Diver", "Advanced Open Water Diver", false],
    ["Ice Diving", "Dry Suit Diver", false],
    // Nothing is left of these but words that say nothing.
    ["Diver", "Diving", false],
    ["", "", false],
  ])("%s and %s: %s", (one, other, same) => {
    expect(isSameCourse(one, other)).toBe(same);
  });

  it("finds one only if it is clear whose it is", () => {
    expect(findCourse("Rescue Diver")?.agency).toBe("PADI");
    expect(findCourse("Deep Diver")).toBeUndefined();
    expect(findCourse("Deep Diver", " ssi ")?.name).toBe("Deep Diving");
    expect(findCourse("Deep Diver", "NAUI")).toBeUndefined();
    expect(findCourse(undefined, "PADI")).toBeUndefined();
  });

  it("offers them by the start of any word", () => {
    expect(suggestCourses("ssi ni").map(({ name }) => name)).toEqual([
      "Enriched Air Nitrox",
      "Night Diving and Limited Visibility",
    ]);
    expect(suggestCourses(" ")).toEqual([]);
  });

  it("prefers a link that was typed", () => {
    const known = entry("a", { name: "Rescue Diver", agency: "PADI" });
    expect(linkOf(known)).toMatch(/^https:\/\/www\.padi\.com\//);
    expect(linkOf({ ...known, link: "https://example.com/" })).toBe("https://example.com/");
    expect(linkOf(entry("b", { name: "Cave Diver", agency: "GUE" }))).toBeUndefined();
  });
});

describe("the page about training", () => {
  it("sorts what is behind and ahead, with dates as precise as they are", () => {
    const planned = (id: string, date?: string, days?: number) =>
      entry(id, { kind: "planned", ...(date && { date }), ...(days && { days }) });
    const sorted = sortTraining(
      [
        entry("old"),
        entry("2020", { date: "2020" }),
        entry("2021", { date: "2021-03" }),
        planned("some day"),
        planned("this year", "2026"),
        planned("this month", "2026-08"),
        planned("last month", "2026-07"),
        planned("since yesterday", "2026-08-14", 2),
        planned("yesterday", "2026-08-14"),
        entry("goal", { kind: "goal" }),
      ],
      TODAY,
    );
    expect(ids(sorted.earned)).toEqual(["2021", "2020", "old"]);
    expect(ids(sorted.overdue)).toEqual(["last month", "yesterday"]);
    expect(sorted.next?.id).toBe("since yesterday");
    expect(ids(sorted.plans)).toEqual(["this month", "this year", "some day"]);
    expect(ids(sorted.goals)).toEqual(["goal"]);
  });

  it("counts days only to a known day", () => {
    expect(daysUntil("2026-08-16", TODAY)).toBe(1);
    expect(daysUntil("2027-08-15", TODAY)).toBe(365);
    expect(daysUntil("2026-09", TODAY)).toBeUndefined();
    expect(daysUntil(undefined, TODAY)).toBeUndefined();
    expect(endOf(entry("a", { date: "2026-12-30", days: 4 }))).toBe("2027-01-02");
    expect(endOf(entry("a", { date: "2026-12", days: 4 }))).toBeUndefined();
  });

  it.each([
    ["2027-04-16", "2027-04-18", "16 to 18 April 2027"],
    ["2027-04-30", "2027-05-02", "30 April to 2 May 2027"],
    ["2026-12-30", "2027-01-02", "30 December 2026 to 2 January 2027"],
  ])("writes %s to %s", (from, to, words) => {
    expect(formatDays(from, to)).toBe(words);
  });

  it("makes a calendar from the first dive to the last plan", () => {
    const years = calendarOf(
      [
        entry("deep", { date: "2024-05-09" }),
        entry("plan", { kind: "planned", date: "2027-04" }),
        entry("some time", { date: "2024" }),
        entry("goal", { kind: "goal", date: "2027-06" }),
      ],
      [
        dive("a", { date: "2024-05-08", maxDepthMeters: 33 }),
        dive("b", { date: "2024-05", maxDepthMeters: 12 }),
        dive("c", { date: "2024-06-01" }),
        dive("d", { date: "2023" }),
        dive("e", {}),
      ],
      TODAY,
    );
    expect(years.map(({ year }) => year)).toEqual([2027, 2026, 2025, 2024, 2023]);
    const [y2027, , , y2024, y2023] = years;
    expect(y2027?.months[3]).toMatchObject({ isPlanned: true, isCertified: false });
    expect(y2027?.months[5]).toMatchObject({ isPlanned: false });
    expect(ids(y2027?.entries ?? [])).toEqual(["plan", "goal"]);
    expect(y2024?.months[4]).toMatchObject({ maxDepthMeters: 33, isCertified: true });
    expect(y2024?.months[5]).toEqual({ hasDives: true, isCertified: false, isPlanned: false });
    expect(ids(y2024?.entries ?? [])).toEqual(["deep", "some time"]);
    expect(y2023?.datelessDives).toBe(1);
  });

  it("has no calendar without a date, and isn't stretched by a mistyped year", () => {
    expect(calendarOf([entry("a")], [dive("a", {})], TODAY)).toEqual([]);
    expect(calendarOf([entry("a", { date: "0201" })], [], TODAY)).toEqual([]);
    expect(
      calendarOf([entry("a", { date: "0201" })], [dive("a", { date: "2025" })], TODAY),
    ).toHaveLength(2);
  });

  it("finds the dives of a course, and courses that aren't listed", () => {
    const dives = [
      dive("late", { purpose: "training", course: "Deep diving", date: "2024-05-09" }),
      dive("early", { purpose: "training", course: "Deep Diver", date: "2024-05-08" }),
      dive("ice", { purpose: "training", course: "Ice Diving" }),
      dive("fun", { purpose: "fun" }),
      dive("open", { purpose: "training" }),
    ];
    const deep = entry("a", { name: "Deep Diver" });
    expect(ids(divesFor(deep, dives))).toEqual(["early", "late"]);
    expect(divesFor({ ...deep, isDry: true }, dives)).toEqual([]);
    expect(divesFor(entry("b"), dives)).toEqual([]);
    expect(unlistedCourses([deep], dives)).toEqual(["Ice Diving"]);
    expect(unlistedCourses([], dives)).toEqual(["Deep diving", "Ice Diving"]);
  });

  it("counts what a goal asks for", () => {
    const goal = entry("goal", { kind: "goal", agency: "PADI", dives: 50, specialties: 5 });
    const all = [
      goal,
      entry("a", { name: "Deep Diver", agency: "PADI" }),
      entry("b", { name: "Nitrox", agency: "padi" }),
      entry("c", { name: "Wreck Diving", agency: "SSI" }),
      entry("d", { name: "Rescue Diver", agency: "PADI" }),
      entry("e", { name: "Night Diver", agency: "PADI", kind: "planned" }),
    ];
    const [specialties, dives] = progressOf(goal, all, [dive("a", { diveNumber: 14 })]);
    expect(specialties).toMatchObject({ have: 2, counted: ["Deep Diver", "Enriched Air Diver"] });
    // The diver has made 14, even if one is in the log.
    expect(dives).toMatchObject({ have: 14, need: 50 });
    expect(progressOf(entry("x", { kind: "goal" }), all, [])).toEqual([]);
  });
});

describe("changes from two devices", () => {
  const plan = entry("a", { kind: "planned", todo: [{ text: "Pack", isDone: false }] });
  const other = entry("b");

  it("changes, adds and deletes one that is as it was", () => {
    const named = { ...plan, name: "Rescue Diver" };
    expect(changeEntry([plan, other], "a", [plan], named)).toEqual([named, other]);
    expect(changeEntry([other], "a", [undefined], plan)).toEqual([other, plan]);
    expect(changeEntry([plan, other], "a", [plan], undefined)).toEqual([other]);
    // As an earlier try left it, whose answer was lost.
    expect(changeEntry([named], "a", [plan, named], plan)).toEqual([plan]);
  });

  it("leaves one that was changed or deleted elsewhere", () => {
    expect(changeEntry([{ ...plan, notes: "New" }], "a", [plan], plan)).toBeUndefined();
    expect(changeEntry([other], "a", [plan], plan)).toBeUndefined();
  });

  it("keeps what was ticked since", () => {
    const ticked = { ...plan, todo: [{ text: "Pack", isDone: true }] };
    const typed = { ...plan, todo: [...(plan.todo ?? []), { text: "Book", isDone: false }] };
    expect(changeEntry([ticked], "a", [plan], typed)).toEqual([
      { ...plan, todo: [...ticked.todo, { text: "Book", isDone: false }] },
    ]);
    const undone = { ...plan, classwork: [{ text: "Exam", isDone: false }] };
    const earned = entry("a", { classwork: [{ text: "Exam", isDone: true }] });
    expect(changeEntry([undone], "a", [undone], earned)).toEqual([earned]);
  });

  it("keeps the ticks of an earlier try apart from those made since", () => {
    const exam = (isDone: boolean) => ({ classwork: [{ text: "Exam", isDone }] });
    const opened = { ...plan, ...exam(false) };
    const tried = { ...plan, ...exam(true), kind: "earned" as const };
    // Earned after all not, once its lost answer turns out to have arrived.
    expect(changeEntry([tried], "a", [opened, tried], opened)).toEqual([opened]);
  });

  it("knows steps with the same text by their order", () => {
    const pool = (...done: boolean[]) => done.map((isDone) => ({ text: "Pool", isDone }));
    const book = { text: "Book", isDone: false };
    const two = { ...plan, todo: pool(false, true) };
    const longer = { ...plan, todo: [book, ...pool(false, true)] };
    expect(toEntry({ ...textsOf(two), todo: "Book\nPool\nPool" }, two)).toEqual({ entry: longer });
    expect(changeEntry([two], "a", [two], longer)).toEqual([longer]);
    // The second was ticked while the form was open.
    const before = { ...plan, todo: pool(false, false) };
    const typed = { ...plan, todo: [book, ...pool(false, false)] };
    expect(changeEntry([two], "a", [before], typed)).toEqual([longer]);
    const tick = { shown: before.todo, index: 1, isDone: true };
    expect(tickStep([before], "a", "todo", tick)).toEqual([two]);
    expect(tickStep([typed], "a", "todo", tick)).toEqual([longer]);
  });

  it("ticks a step by its text once others came before it", () => {
    const book = { text: "Book", isDone: false };
    const moved = { ...plan, todo: [book, ...(plan.todo ?? [])] };
    const tick = { shown: plan.todo ?? [], index: 0, isDone: true };
    expect(tickStep([moved, other], "a", "todo", tick)).toEqual([
      { ...plan, todo: [book, { text: "Pack", isDone: true }] },
      other,
    ]);
    const gone = { ...plan, todo: [book] };
    expect(tickStep([gone], "a", "todo", tick)).toEqual([gone]);
  });
});

describe("the form", () => {
  it("gives back what it was opened with", () => {
    const full = entry("a", {
      kind: "planned",
      name: "Rescue Diver",
      agency: "PADI",
      date: "2027-04-06",
      days: 3,
      place: "Bonaire",
      diveCenter: "A centre",
      instructor: "Someone",
      number: "A-1",
      link: "https://example.com/a",
      notes: "Two\nlines",
      todo: [{ text: "Medical form", isDone: true }],
      isDry: true,
      classwork: [{ text: "Exam", isDone: false }],
      dives: 50,
      specialties: 5,
    });
    expect(toEntry(textsOf(full), full)).toEqual({ entry: full });
  });

  it("has done its classwork once it is earned", () => {
    const done = entry("a", { classwork: [{ text: "Exam", isDone: false }] });
    expect(toEntry(textsOf(done), done)).toEqual({
      entry: { ...done, classwork: [{ text: "Exam", isDone: true }] },
    });
  });

  it.each([
    [{ year: "19" }, "year"],
    [{ year: "2019", month: "02", day: "30" }, "day"],
    [{ dives: "many" }, "dives"],
    [{ dives: "0" }, "dives"],
    [{ days: "1" }, "days"],
    [{ link: "javascript:alert(1)" }, "link"],
    [{ name: "x".repeat(201) }, "name"],
    [{ todo: "x".repeat(201) }, "todo"],
  ])("refuses %j", (typed, key) => {
    const empty = entry("a");
    const result = toEntry({ ...textsOf(empty), ...typed }, empty);
    expect(Object.keys("errors" in result ? result.errors : {})).toEqual([key]);
  });

  it("takes an address without its beginning", () => {
    const empty = entry("a");
    expect(toEntry({ ...textsOf(empty), link: "example.com/a" }, empty)).toMatchObject({
      entry: { link: "https://example.com/a" },
    });
  });
});
