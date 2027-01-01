import { NO_SUCH_DAY, readDate } from "./draft";
import { sameStep, type TrainingEntry, trainingSchema } from "./training";

const PLAIN = [
  "name",
  "agency",
  "place",
  "diveCenter",
  "instructor",
  "number",
  "link",
  "notes",
] as const;
const NUMBERS = ["days", "dives", "specialties"] as const;

export type TextKey =
  | (typeof PLAIN)[number]
  | (typeof NUMBERS)[number]
  | "year"
  | "month"
  | "day"
  | "todo"
  | "classwork";

/** A half-filled form. */
export type Texts = Record<TextKey, string>;
export type Errors = Partial<Texts>;

export function textsOf(entry: TrainingEntry): Texts {
  const [year = "", month = "", day = ""] = entry.date?.split("-") ?? [];
  const plain = Object.fromEntries(PLAIN.map((key) => [key, entry[key] ?? ""]));
  const numbers = Object.fromEntries(NUMBERS.map((key) => [key, entry[key]?.toString() ?? ""]));
  return {
    ...(plain as Record<(typeof PLAIN)[number], string>),
    ...(numbers as Record<(typeof NUMBERS)[number], string>),
    year,
    month,
    day: day.replace(/^0/, ""),
    todo: linesOf(entry.todo),
    classwork: linesOf(entry.classwork),
  };
}

type Steps = TrainingEntry["todo"];

const linesOf = (steps: Steps = []) => steps.map(({ text }) => text).join("\n");

/** What was ticked stays ticked if its words are the same. */
function stepsOf(typed: string, before: Steps = []): Steps {
  const lines = typed
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  if (lines.length === 0) return undefined;
  const steps = lines.map((text) => ({ text, isDone: false }));
  return steps.map((step, index) => sameStep(steps, index, before) ?? step);
}

const TOO_MANY = "Use at most 100 lines, of at most 200 characters.";

const EXPLAINED: Errors = {
  link: "Use a whole address, such as https://www.example.com.",
  day: NO_SUCH_DAY,
  todo: TOO_MANY,
  classwork: TOO_MANY,
  days: "Use a whole number from 2 to 366, or leave it empty.",
};

/** What was typed, or what is wrong with it. */
export function toEntry(
  texts: Texts,
  { id, kind, isDry, todo, classwork }: TrainingEntry,
): { entry: TrainingEntry } | { errors: Errors } {
  const { date, errors: inDate } = readDate(texts);
  const errors: Errors = { ...inDate };
  const entry: Record<string, unknown> = { id, kind };
  for (const key of PLAIN) if (texts[key].trim()) entry[key] = texts[key].trim();
  for (const key of NUMBERS) if (texts[key].trim()) entry[key] = Number(texts[key].trim());
  if (date) entry.date = date;
  if (typeof entry.link === "string" && !entry.link.includes(":")) {
    entry.link = `https://${entry.link}`;
  }
  if (isDry) entry.isDry = true;
  const toDo = stepsOf(texts.todo, todo);
  if (toDo) entry.todo = toDo;
  const learned = stepsOf(texts.classwork, classwork);
  // Whoever has the certification has done all of it.
  if (learned) {
    entry.classwork =
      kind === "earned" ? learned.map((one) => ({ ...one, isDone: true })) : learned;
  }

  // Checked even if the date is wrong, so that every mistake is shown at once.
  const result = trainingSchema.safeParse([entry]);
  for (const { path, code } of result.error?.issues ?? []) {
    const key = (path[1] === "date" ? "day" : (path[1] ?? "notes")) as TextKey;
    errors[key] ??=
      EXPLAINED[key] ??
      (code === "too_big" && !NUMBERS.includes(key as (typeof NUMBERS)[number])
        ? "This is too long."
        : "Use a whole number above zero, or leave it empty.");
  }
  const [checked] = result.data ?? [];
  return checked && Object.keys(errors).length === 0 ? { entry: checked } : { errors };
}
