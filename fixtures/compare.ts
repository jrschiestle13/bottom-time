// Compares the made-up files with real exports, which stay out of the repository:
//
//   npm run fixtures:compare -- suunto private/*.json
//
// Says which fields only one side has, and whether a value from a real file is in a made-up one. Prints no values.
import { readdirSync, readFileSync } from "node:fs";
import { basename } from "node:path";

/** Every value in a file, by the path to it, such as `DeviceLog.Samples[].Depth`. */
function* values(value: unknown, path = ""): Generator<[path: string, value: unknown]> {
  if (Array.isArray(value)) {
    for (const entry of value) yield* values(entry, `${path}[]`);
  } else if (value && typeof value === "object") {
    for (const [key, entry] of Object.entries(value)) yield* values(entry, `${path}.${key}`);
  } else {
    yield [path, value];
  }
}

/** Long enough that both sides don't have it by chance: 8 digits, or text with a digit in it. */
const isTelling = (path: string, value: unknown) =>
  typeof value === "number"
    ? // The route has thousands of 32-bit numbers. They look long, but some are the same by chance.
      !(path.includes(".DiveRoute.") && Math.fround(value) === value) &&
      String(Math.abs(value)).replace(/\D|0+$/g, "").length >= 8
    : typeof value === "string" && value.length >= 5 && /\d/.test(value);

/** Parts of a value that give a dive away on their own: the day, and the position to about 100 metres. */
function partsOf(path: string, value: unknown): string[] {
  if (typeof value === "number" && value !== 0 && /(Lat|Long)itude$/.test(path)) {
    // As small as this, it may be in radians.
    return [`${path.slice(-9)} ${value.toFixed(Math.abs(value) < Math.PI ? 5 : 3)}`];
  }
  return typeof value === "string" ? (/^\d{4}-\d\d-\d\d/.exec(value) ?? []).slice(0, 1) : [];
}

function survey(files: string[]) {
  const types = new Map<string, Set<string>>();
  const telling = new Map<unknown, string>();
  for (const file of files) {
    for (const [path, value] of values(JSON.parse(readFileSync(file, "utf8")))) {
      types.set(path, (types.get(path) ?? new Set()).add(value === null ? "null" : typeof value));
      if (isTelling(path, value)) telling.set(value, path);
      for (const part of partsOf(path, value)) telling.set(part, path);
    }
  }
  return { types, telling };
}

const [folder = "", ...realFiles] = process.argv.slice(2);
if (realFiles.length === 0)
  throw new Error("Name a folder of fixtures/ and at least one real file.");
const madeUpFiles = readdirSync(new URL(`${folder}/`, import.meta.url)).map(
  (name) => `fixtures/${folder}/${name}`,
);
const real = survey(realFiles);
const madeUp = survey(madeUpFiles);

const list = (title: string, lines: string[]) =>
  console.log(`${title}: ${lines.length || "none"}${lines.map((line) => `\n  ${line}`).join("")}`);

console.log(`${madeUpFiles.map((file) => basename(file)).join(", ")}\n`);
const missing = (from: typeof real, other: typeof real) =>
  [...from.types.keys()].filter((path) => !other.types.has(path));
list("Only in the real files", missing(real, madeUp));
list("Only in the made-up files", missing(madeUp, real));
list(
  "Of another type",
  [...real.types].flatMap(([path, types]) => {
    const others = madeUp.types.get(path);
    const extra = [...types].filter((type) => others && !others.has(type));
    return extra.length > 0 ? `${path} is sometimes ${extra.join(", ")} in the real files` : [];
  }),
);
const shared = [...real.telling].filter(([value]) => madeUp.telling.has(value));
list(
  "The same telling value in both",
  shared.map(([, path]) => path),
);
if (shared.length > 0) process.exitCode = 1;
