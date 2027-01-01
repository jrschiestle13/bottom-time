import { z } from "zod";
import { findCourse, isSameCourse } from "./courses";
import { type Dive, diveFieldsSchema } from "./dive";
import { oldestFirst, plain } from "./logbook";
import { idSchema, same } from "./source";

// Certifications, plans and goals. They say nothing about a dive: a dive says itself which course it was made for.

/** The server reads at most 256 KB at a time. */
const MOST_CHARACTERS = 250_000;

const text = z.string().trim().min(1).max(200);
const date = diveFieldsSchema.shape.date;
const steps = z
  .array(z.strictObject({ text, isDone: z.boolean() }))
  .min(1)
  .max(100);
const count = z.number().int().positive().max(100_000);

const entrySchema = z.strictObject({
  id: idSchema,
  kind: z.enum(["earned", "planned", "goal"]),
  name: text.optional(),
  /** Who gives it, such as PADI or SSI. */
  agency: text.optional(),
  /** When it was earned, begins, or should be reached. As precise as is known, like the date of a dive. */
  date,
  /** How many days it takes, if it is more than one. */
  days: z.number().int().min(2).max(366).optional(),
  place: text.optional(),
  diveCenter: text.optional(),
  instructor: text.optional(),
  /** What is on the card. */
  number: text.optional(),
  /** Only a web page, since a link could also run something. */
  link: z
    .url({ protocol: /^https?$/ })
    .max(2000)
    .optional(),
  notes: z.string().trim().min(1).max(20_000).optional(),
  /** What to do before it. */
  todo: steps.optional(),
  /** Taught without dives, such as first aid. */
  isDry: z.literal(true).optional(),
  /** What there is to it in place of dives, such as theory and an exam. */
  classwork: steps.optional(),
  /** What a goal counts up to. */
  dives: count.optional(),
  specialties: count.optional(),
});

export type TrainingEntry = z.infer<typeof entrySchema>;
export type TrainingKind = TrainingEntry["kind"];

export const trainingSchema = z
  .array(entrySchema)
  .max(500)
  .refine(
    (entries) => JSON.stringify(entries).length <= MOST_CHARACTERS,
    "That is too much to save.",
  )
  .refine(
    (entries) => new Set(entries.map(({ id }) => id)).size === entries.length,
    "Two of them have the same id.",
  );

/** Adds one, or puts it in the place of what it was. */
export const withEntry = (all: TrainingEntry[], entry: TrainingEntry): TrainingEntry[] =>
  all.some(({ id }) => id === entry.id)
    ? all.map((one) => (one.id === entry.id ? entry : one))
    : [...all, entry];

export type Step = NonNullable<TrainingEntry["todo"]>[number];

/**
 * The step of another list that is the one at `index` here. Steps are known by their text, and when that repeats, the
 * second here is the second there.
 */
export function sameStep(here: Step[], index: number, there: Step[] = []): Step | undefined {
  const isSame = ({ text }: Step) => text === here[index]?.text;
  return there.filter(isSame)[here.slice(0, index).filter(isSame).length];
}

const unticked = (steps: Step[] | undefined) => steps?.map(({ text }) => text);

/** The same but for its ticks, which are changed beside the form. */
const isAsBefore = (one: TrainingEntry | undefined, now: TrainingEntry | undefined) =>
  one && now
    ? same(
        { ...one, todo: unticked(one.todo), classwork: unticked(one.classwork) },
        { ...now, todo: unticked(now.todo), classwork: unticked(now.classwork) },
      )
    : one === now;

/** With what was ticked or unticked beside the form since it was as in `was`. */
function withTicksOf(
  now: TrainingEntry | undefined,
  was: TrainingEntry | undefined,
  entry: TrainingEntry,
): TrainingEntry {
  const ticked = (of: "todo" | "classwork") => {
    const steps = entry[of];
    // The classroom work of an earned one is all done.
    if (!steps || (of === "classwork" && entry.kind === "earned")) return undefined;
    const merged = steps.map((step, index) => {
      const before = sameStep(steps, index, was?.[of]);
      const after = sameStep(steps, index, now?.[of]);
      return before && after && before.isDone !== after.isDone
        ? { ...step, isDone: after.isDone }
        : step;
    });
    return { [of]: merged };
  };
  return { ...entry, ...ticked("todo"), ...ticked("classwork") };
}

/**
 * Changes one, or takes it out, unless it isn't as it was when the change began: then someone changed it elsewhere,
 * and this returns nothing. `before` is how it may be: as it was opened, or as an earlier try left it.
 */
export function changeEntry(
  all: TrainingEntry[],
  id: string,
  before: (TrainingEntry | undefined)[],
  entry: TrainingEntry | undefined,
): TrainingEntry[] | undefined {
  const now = all.find((one) => one.id === id);
  const at = before.findLastIndex((one) => isAsBefore(one, now));
  if (at < 0) return undefined;
  return entry
    ? withEntry(all, withTicksOf(now, before[at], entry))
    : all.filter((one) => one.id !== id);
}

/** Ticks the step at `index` of those that are `shown`. They may have been changed elsewhere since. */
export const tickStep = (
  all: TrainingEntry[],
  id: string,
  of: "todo" | "classwork",
  { shown, index, isDone }: { shown: Step[]; index: number; isDone: boolean },
): TrainingEntry[] =>
  all.map((entry) => {
    const steps = entry.id === id && entry[of];
    if (!steps) return entry;
    const at = steps.indexOf(sameStep(shown, index, steps) as Step);
    return { ...entry, [of]: steps.map((one, n) => (n === at ? { ...one, isDone } : one)) };
  });

/** Adds what isn't here. What is here stays as it is. */
export const restoreTraining = (
  here: TrainingEntry[],
  backup: TrainingEntry[],
): TrainingEntry[] => [
  ...here,
  ...backup.filter(({ id }) => !here.some((entry) => entry.id === id)),
];

/** The page about it: the one that was typed, or else the one of its agency. */
export const linkOf = ({ name, agency, link }: TrainingEntry): string | undefined =>
  link ?? findCourse(name, agency)?.link;

/** Dives that were made for it, oldest first. One that is taught without dives has none. */
export const divesFor = ({ name, isDry }: TrainingEntry, dives: Dive[]): Dive[] =>
  name === undefined || isDry
    ? []
    : oldestFirst(
        dives.filter(
          ({ purpose, course }) => purpose === "training" && course && isSameCourse(course, name),
        ),
      );

/** Courses that dives were made for and that aren't here in any form, the latest first. */
export function unlistedCourses(entries: TrainingEntry[], dives: Dive[]): string[] {
  const found: string[] = [];
  for (const { purpose, course } of oldestFirst(dives).toReversed()) {
    if (purpose !== "training" || !course) continue;
    const isKnown = [...entries.map(({ name }) => name), ...found].some(
      (name) => name !== undefined && isSameCourse(name, course),
    );
    if (!isKnown) found.push(course);
  }
  return found;
}

/** The last day that a date can mean: "2027-02" can be the 28th. */
function lastDayOf(date: string): string {
  const [year = "", month = "12", day] = date.split("-");
  if (day) return date;
  // Day 0 of the next month. In UTC, so that no time zone can move it.
  const last = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  return `${year}-${month}-${String(last).padStart(2, "0")}`;
}

/** Earliest first. What could still be on the last day of a month or year comes after what is sure to be before. */
const byDate = (a: TrainingEntry, b: TrainingEntry) => {
  const [one, other] = [a, b].map(({ date }) => (date ? lastDayOf(date) : "9999"));
  return (one as string) < (other as string) ? -1 : (one as string) > (other as string) ? 1 : 0;
};

export interface Training {
  /** Newest first. Those without a date are at the end, since they are usually the old ones. */
  earned: TrainingEntry[];
  /** Plans whose time has passed. */
  overdue: TrainingEntry[];
  /** The plan that comes first. */
  next: TrainingEntry | undefined;
  /** The other plans, in the order they come. */
  plans: TrainingEntry[];
  goals: TrainingEntry[];
}

/** Sorts them for the page. `today` is YYYY-MM-DD. */
export function sortTraining(entries: TrainingEntry[], today: string): Training {
  const of = (kind: TrainingKind) =>
    entries.filter((entry) => entry.kind === kind).toSorted(byDate);
  const isOver = (entry: TrainingEntry) => {
    const last = endOf(entry) ?? entry.date;
    return last !== undefined && lastDayOf(last) < today;
  };
  const [next, ...plans] = of("planned").filter((entry) => !isOver(entry));
  const earned = of("earned");
  return {
    earned: [
      ...earned.filter(({ date }) => date).toReversed(),
      ...earned.filter(({ date }) => !date),
    ],
    overdue: of("planned").filter(isOver),
    next,
    plans,
    goals: of("goal"),
  };
}

const DAY = 24 * 60 * 60 * 1000;

/** The last day of something that takes several and begins on a known one. */
export const endOf = ({ date, days }: TrainingEntry): string | undefined =>
  date?.length === 10 && days
    ? new Date(Date.parse(date) + (days - 1) * DAY).toISOString().slice(0, 10)
    : undefined;

/** Whole days until a date that is known to the day. Negative once it has begun. */
export function daysUntil(date: string | undefined, today: string): number | undefined {
  if (date?.length !== 10) return undefined;
  return Math.round((Date.parse(date) - Date.parse(today)) / DAY);
}

export interface Progress {
  what: "dives" | "specialties";
  have: number;
  need: number;
  /** Which were counted, by name. */
  counted?: string[];
}

/** How far a goal is. */
export function progressOf(
  { agency, dives: needsDives, specialties: needsSpecialties }: TrainingEntry,
  entries: TrainingEntry[],
  dives: Dive[],
): Progress[] {
  const result: Progress[] = [];
  if (needsSpecialties !== undefined) {
    const counted = new Set<string>();
    for (const one of entries) {
      // Agencies only count their own.
      const isOther = agency && plain(one.agency ?? "") !== plain(agency);
      const course = findCourse(one.name, one.agency);
      if (one.kind !== "earned" || isOther || !course?.isSpecialty) continue;
      counted.add(course.name);
    }
    const names = [...counted];
    result.push({
      what: "specialties",
      have: names.length,
      need: needsSpecialties,
      counted: names,
    });
  }
  if (needsDives !== undefined) {
    // The diver's own count is higher if the first dives aren't in the log.
    const numbers = dives.map(({ diveNumber = 0 }) => diveNumber);
    const have = numbers.reduce((most, number) => Math.max(most, number), dives.length);
    result.push({ what: "dives", have, need: needsDives });
  }
  return result;
}

export interface Month {
  /** The deepest dive in it. */
  maxDepthMeters?: number;
  /** Whether there were dives, even if none says how deep it went. */
  hasDives: boolean;
  isCertified: boolean;
  isPlanned: boolean;
}

export interface Year {
  year: number;
  /** January first. */
  months: Month[];
  /** Dives that only say the year. */
  datelessDives: number;
  /** Everything of that year, in the order of the calendar. Those that only say the year come last. */
  entries: TrainingEntry[];
}

/** Longer than anyone dives. One mistyped year mustn't make a page of thousands. */
const MOST_YEARS = 100;

/** Every year from the first dive or certification to the last plan, newest first. */
export function calendarOf(entries: TrainingEntry[], dives: Dive[], today: string): Year[] {
  const yearOf = (date: string) => Number(date.slice(0, 4));
  const now = yearOf(today);
  const known = [...dives, ...entries].flatMap(({ date }) => (date ? [yearOf(date)] : []));
  const inReach = known.filter((year) => Math.abs(year - now) < MOST_YEARS);
  if (inReach.length === 0) return [];
  const first = Math.min(now, ...inReach);
  const last = Math.max(now, ...inReach);

  const years = new Map<number, Year>();
  for (let year = last; year >= first; year--) {
    const months = Array.from({ length: 12 }, () => ({
      hasDives: false,
      isCertified: false,
      isPlanned: false,
    }));
    years.set(year, { year, months, datelessDives: 0, entries: [] });
  }
  const monthOf = (date: string) => {
    const [, month] = date.split("-");
    return month ? years.get(yearOf(date))?.months[Number(month) - 1] : undefined;
  };

  for (const { date, maxDepthMeters } of dives) {
    if (!date) continue;
    const month = monthOf(date);
    const year = years.get(yearOf(date));
    if (month) {
      month.hasDives = true;
      if (maxDepthMeters !== undefined) {
        month.maxDepthMeters = Math.max(month.maxDepthMeters ?? 0, maxDepthMeters);
      }
    } else if (year) year.datelessDives++;
  }
  for (const entry of entries.toSorted(byDate)) {
    if (!entry.date) continue;
    years.get(yearOf(entry.date))?.entries.push(entry);
    const month = monthOf(entry.date);
    if (month && entry.kind === "earned") month.isCertified = true;
    else if (month && entry.kind === "planned") month.isPlanned = true;
  }
  return [...years.values()];
}
