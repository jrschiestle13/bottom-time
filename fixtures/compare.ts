// Compares the made-up files with real exports, which stay out of the repository:
//
//   npm run fixtures:compare -- suunto private/*.json
//
// Says where the two differ in shape, and looks for anything copied from a real file. Names fields, and prints no
// values. What it can't find is in the README.
import { execFileSync } from "node:child_process";
import { readdirSync, readFileSync, statSync } from "node:fs";

/** How many changes in a row are the same only if one was copied from the other. */
const RUN = 8;
/** Closer than this, a made-up position is too close to a real one, in kilometres. */
const TOO_CLOSE = 1;

interface Position {
  path: string;
  latitude: number;
  longitude: number;
}

/** A reading, and how many times in a row it was there. */
interface Step {
  value: number;
  times: number;
}

interface Survey {
  /** Each object by its path and its keys, and each value by its path and its type. */
  shapes: Set<string>;
  /** Long numbers and rows of readings, with the path to them. */
  copies: Map<string, string>;
  texts: Map<string, string>;
  positions: Position[];
}

function survey(files: string[]): Survey {
  const result: Survey = { shapes: new Set(), copies: new Map(), texts: new Map(), positions: [] };
  for (const [index, file] of files.entries()) {
    try {
      look(JSON.parse(readFileSync(file, "utf8")), "", new Map(), result);
    } catch {
      // The error itself may quote the file.
      throw new Error(`File ${index + 1} couldn't be read as JSON.`);
    }
  }
  return result;
}

/** `latest` has the last few changes at each path of this file. */
function look(value: unknown, path: string, latest: Map<string, Step[]>, found: Survey) {
  if (Array.isArray(value)) {
    for (const entry of value) look(entry, `${path}[]`, latest, found);
    return;
  }
  if (value && typeof value === "object") {
    // Some objects have an id, a year or a month for a key.
    const keys = Object.keys(value).map((key) => (/^\d+$/.test(key) ? "#" : key));
    found.shapes.add(`${path || "."} {${[...new Set(keys)].toSorted().join(", ")}}`);
    const numberAt = (name: RegExp) =>
      Number(Object.entries(value).find(([key]) => name.test(key))?.[1]);
    const latitude = numberAt(/lat(itude)?$/i);
    const longitude = numberAt(/(lon|lng|long|longitude)$/i);
    if (latitude || longitude) found.positions.push({ path, latitude, longitude });
    for (const [key, entry] of Object.entries(value)) {
      look(entry, `${path}.${/^\d+$/.test(key) ? "#" : key}`, latest, found);
    }
    return;
  }
  found.shapes.add(`${path}: ${value === null ? "null" : typeof value}`);
  if (typeof value === "string" && value.trim()) found.texts.set(value.trim(), path);
  if (typeof value !== "number") return;
  // Of a dive, a site or a person. The lists of words and animals are the same for everyone.
  if (/id$|phone/i.test(path) && !path.includes("wildlife") && value >= 1000) {
    found.copies.set(`id ${value}`, path);
  }
  // The route has thousands of 32-bit numbers. They look long, but a few are the same by chance.
  const isShort = Math.fround(value) === value;
  if (!isShort && String(Math.abs(value)).replace(/\D|0+$/g, "").length >= 8) {
    found.copies.set(`${value}`, path);
  }
  const steps = latest.get(path) ?? [];
  latest.set(path, steps);
  const last = steps.at(-1);
  if (last?.value === value) {
    last.times++;
    return;
  }
  // The last value has now been there as long as it was going to be.
  if (steps.length === RUN && !isCounting(steps)) {
    const run = steps.map((step) => `${step.value}x${step.times}`);
    if (new Set(run).size > RUN / 2) {
      found.copies.set(`${path} ${run}`, `${path}, ${RUN} changes in a row`);
    }
  }
  steps.push({ value, times: 1 });
  if (steps.length > RUN) steps.shift();
}

/** Going up or down by the same amount each time proves nothing. */
const isCounting = (steps: Step[]) =>
  new Set(steps.slice(1).map(({ value }, index) => value - (steps[index]?.value ?? 0))).size < 3;

/** Numbers this small are taken for radians. As degrees they would be in the open sea off Ghana. */
const inDegrees = ({ latitude, longitude }: Position) =>
  Math.abs(latitude) < Math.PI / 2 && Math.abs(longitude) < Math.PI
    ? [(latitude * 180) / Math.PI, (longitude * 180) / Math.PI]
    : [latitude, longitude];

/** Kilometres between two positions, near enough for ones that are close. */
function apart(one: Position, other: Position) {
  const [north = 0, east = 0] = inDegrees(one);
  const [otherNorth = 0, otherEast = 0] = inDegrees(other);
  const narrower = Math.cos((north * Math.PI) / 180);
  return Math.hypot(north - otherNorth, (east - otherEast) * narrower) * 111.32;
}

const [folder = "", ...realFiles] = process.argv.slice(2);
if (realFiles.length === 0) {
  throw new Error("Name a folder of fixtures/ and at least one real file.");
}
const real = survey(realFiles);
const madeUp = survey(
  readdirSync(new URL(`${folder}/`, import.meta.url)).map((name) => `fixtures/${folder}/${name}`),
);

function list(title: string, lines: string[]) {
  const all = [...new Set(lines)];
  console.log(`${title}: ${all.length || "none"}${all.map((line) => `\n  ${line}`).join("")}`);
  return all.length;
}

list(
  "Only in real files",
  [...real.shapes].filter((shape) => !madeUp.shapes.has(shape)),
);
list(
  "Only in made-up files",
  [...madeUp.shapes].filter((shape) => !real.shapes.has(shape)),
);
list(
  "The same text in both. Fine for words of the format, but not for a name or a note",
  [...real.texts].flatMap(([text, path]) => (madeUp.texts.has(text) ? path : [])),
);

// Everything in the repository, since a real value could also be in the source of these files or in the docs.
const everywhere = execFileSync("git", [
  "ls-files",
  "-z",
  "--cached",
  "--others",
  "--exclude-standard",
])
  .toString()
  .split("\0")
  // Another repository in here is listed as a folder.
  .filter((name) => statSync(name, { throwIfNoEntry: false })?.isFile())
  // The public lists of dive sites and wrecks have most of the names there are.
  .filter((name) => !name.startsWith("data/dive-sites/") && !name.startsWith("data/noaa-wrecks/"))
  .map((name) => ({ name, content: readFileSync(name, "utf8") }));
/** Texts with a number in them, such as a serial number. Of a time only the day, since every second is in there. */
const telling = new Map(
  [...real.texts]
    // A time of day or a row of two-digit codes is the same by chance, 0000-00-00 is no date, and the words for the
    // animals are SSI's own.
    .filter(([text]) => text.length >= 5 && /\d/.test(text) && !/^\d\d([:,]\d\d)+$/.test(text))
    .filter(([text, path]) => !text.startsWith("0000") && !/wildlife|^\.exportedAt/.test(path))
    .map(([text, path]) => [/^\d{4}-\d\d-\d\d(?=[T ])/.exec(text)?.[0] ?? text, path]),
);
const leaks = [
  ...[...real.copies].flatMap(([copy, path]) => (madeUp.copies.has(copy) ? path : [])),
  ...real.positions.flatMap((one) =>
    madeUp.positions.some((other) => apart(one, other) < TOO_CLOSE) ? `${one.path}, position` : [],
  ),
  ...[...telling].flatMap(([text, path]) =>
    everywhere.flatMap(({ name, content }) =>
      content.includes(text) ? `${path}, in ${name}` : [],
    ),
  ),
];
if (list("LEAKED from a real file", leaks) > 0) process.exitCode = 1;
