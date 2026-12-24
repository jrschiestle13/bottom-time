import { type DiveFields, diveFieldsSchema, pressure } from "./dive";
import type { Readings, ReadResult, Series } from "./source";

type Loose = Record<string, unknown>;

const SCUBA = 51;
const NOT_SUUNTO = "This isn't a dive from the Suunto app.";

/** Reads one file from the Suunto app's JSON export. The format and its traps: docs/research.md. */
export function readSuunto(text: string): ReadResult {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    return { problem: "This file is damaged, or isn't from the Suunto app." };
  }
  const log = object(object(file)?.DeviceLog);
  const header = object(log?.Header);
  if (!log || !header) return { problem: NOT_SUUNTO };
  const activity = header.ActivityType;
  if (activity !== undefined && activity !== SCUBA) {
    return { problem: "This is an activity from the watch, but not a scuba dive." };
  }
  const start = readTime(header.DateTime);
  if (!start) return { problem: "This file doesn't say when the dive was." };

  const samples = readSamples(log.Samples, start.instant);
  const duration = positive(header.DiveTime);
  // Recording goes on after surfacing, and the tank is often emptied then. The dive time alone doesn't
  // say when that was: it counts from the water, and recording starts a little before.
  const end = Math.max(duration ?? 0, lastUnderwater(samples));
  const during = samples.filter(({ seconds }) => seconds >= 0 && seconds <= end);

  const depth = readings(during, ({ Depth }) => number(Depth));
  const temperature = readings(during, ({ Temperature }) => celsius(Temperature));
  const tanks = tankReadings(during);
  const route = readRoute(during);

  const temperatures = object(header.Temperature);
  // The two are swapped in the file, so take them as they are and not by name.
  const recorded = [celsius(temperatures?.Min), celsius(temperatures?.Max)].filter(isNumber);
  const waterTemperatures = recorded.length > 0 ? recorded : (temperature?.values ?? []);

  const fields = plausible({
    ...start.fields,
    ...readOrigin(samples),
    durationSeconds: duration && Math.round(duration),
    maxDepthMeters: number(object(header.Depth)?.Max) ?? highest(depth?.values),
    avgDepthMeters: number(header.DepthAverage),
    minWaterTempCelsius: lowest(waterTemperatures),
    maxWaterTempCelsius: highest(waterTemperatures),
    tanks:
      tanks.length > 0
        ? tanks.map(({ values }) => ({ startBar: values[0], endBar: values.at(-1) }))
        : undefined,
    notes: typeof header.Notes === "string" && header.Notes.trim() ? header.Notes : undefined,
  });

  // The file has no id. One watch can't start two dives at the same moment.
  const serial = object(header.Device)?.SerialNumber;
  const watch = typeof serial === "string" && serial ? serial.slice(0, 100) : "unknown";
  const key = `${watch}@${new Date(start.instant).toISOString()}`;

  const series: Series = {
    ...(depth && { depthMeters: depth }),
    ...(temperature && { temperatureCelsius: temperature }),
    ...(tanks.length > 0 && { tankBar: tanks }),
    ...(route && { route }),
  };
  return { found: [{ source: { kind: "suunto", key, fields }, series, original: text }] };
}

const object = (value: unknown): Loose | undefined =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Loose) : undefined;
const isNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value);
const number = (value: unknown) => (isNumber(value) ? value : undefined);
const positive = (value: unknown) => (isNumber(value) && value > 0 ? value : undefined);

// Not Math.min(...values): a long dive has more readings than a function can take arguments.
const lowest = (values: number[] = []) =>
  values.length > 0 ? values.reduce((a, b) => Math.min(a, b)) : undefined;
const highest = (values: number[] = []) =>
  values.length > 0 ? values.reduce((a, b) => Math.max(a, b)) : undefined;

/** Converting leaves tails like 27.600000000000023. No sensor is finer than this. */
const tidy = (value: number) => Number(value.toFixed(3));
const celsius = (kelvin: unknown) => (isNumber(kelvin) ? tidy(kelvin - 273.15) : undefined);
const bar = (pascal: unknown) => (isNumber(pascal) ? tidy(pascal / 100_000) : undefined);

const TIME = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d)(:\d\d(?:\.\d+)?)?(Z|([+-])(\d\d):?(\d\d))?$/;

/** Splits a time into what the clock said at the dive site and the moment it was. */
function readTime(value: unknown) {
  const match = typeof value === "string" ? TIME.exec(value) : null;
  if (!match) return undefined;
  const [, date, entryTime, seconds = ":00", zone, sign, hours, minutes] = match;
  const offset = (Number(hours ?? 0) * 60 + Number(minutes ?? 0)) * (sign === "-" ? -1 : 1);
  const clock = Date.parse(`${date}T${entryTime}${seconds}Z`);
  if (Number.isNaN(clock)) return undefined;
  return {
    instant: clock - offset * 60_000,
    // Adding 0 turns the -0 of "-00:00" into 0.
    fields: { date, entryTime, utcOffsetMinutes: zone ? offset + 0 : undefined },
  };
}

type Sample = Loose & { seconds: number };

/** Each sensor writes its own entries, slightly out of order. */
function readSamples(value: unknown, start: number): Sample[] {
  if (!Array.isArray(value)) return [];
  return value
    .flatMap((entry) => {
      const sample = object(entry);
      const time = readTime(sample?.TimeISO8601);
      return sample && time ? [{ ...sample, seconds: (time.instant - start) / 1000 }] : [];
    })
    .sort((a, b) => a.seconds - b.seconds);
}

/** Waves count for a little depth, so a swim back at the surface isn't under water. */
const lastUnderwater = (samples: Sample[]) =>
  samples.findLast(({ Depth }) => isNumber(Depth) && Depth > 1)?.seconds ?? 0;

function readings(
  samples: Sample[],
  read: (sample: Sample) => number | undefined,
): Readings | undefined {
  const result: Readings = { seconds: [], values: [] };
  for (const sample of samples) {
    const value = read(sample);
    if (value === undefined) continue;
    result.seconds.push(sample.seconds);
    result.values.push(value);
  }
  return result.values.length > 0 ? result : undefined;
}

/** Five numbered places are always listed. Those without a transmitter are never filled in. */
function tankReadings(samples: Sample[]): Readings[] {
  const listed = ({ Cylinders }: Sample): Loose[] =>
    Array.isArray(Cylinders) ? Cylinders.map((entry) => object(entry) ?? {}) : [];
  const numbers = new Set(
    samples.flatMap((sample) => listed(sample).map((tank) => tank.GasNumber)),
  );
  return [...numbers]
    .filter(isNumber)
    .sort((a, b) => a - b)
    .slice(0, 10)
    .flatMap((wanted) => {
      const found = readings(samples, (sample) => {
        const value = bar(
          positive(listed(sample).find(({ GasNumber }) => GasNumber === wanted)?.Pressure),
        );
        return pressure.safeParse(value).success ? value : undefined;
      });
      return found ?? [];
    });
}

function readRoute(samples: Sample[]): Series["route"] {
  const route = { seconds: [] as number[], east: [] as number[], north: [] as number[] };
  for (const { seconds, DiveRoute } of samples) {
    const { X, Y } = object(DiveRoute) ?? {};
    if (!isNumber(X) || !isNumber(Y)) continue;
    route.seconds.push(seconds);
    route.east.push(X);
    route.north.push(Y);
  }
  return route.seconds.length > 0 ? route : undefined;
}

/** Where the route starts, in degrees. Without a position the watch writes 0, 0. */
function readOrigin(samples: Sample[]) {
  for (const { DiveRouteOrigin } of samples) {
    const { Latitude: latitude, Longitude: longitude } = object(DiveRouteOrigin) ?? {};
    if (isNumber(latitude) && isNumber(longitude) && (latitude !== 0 || longitude !== 0)) {
      return { latitude, longitude };
    }
  }
  return {};
}

/** Leaves out what can't be right, so that one odd reading doesn't lose the dive. */
function plausible(fields: { [Key in keyof DiveFields]: unknown }): DiveFields {
  return Object.fromEntries(
    Object.entries(fields).flatMap(([key, value]) => {
      const result = diveFieldsSchema.shape[key as keyof DiveFields].safeParse(value);
      return result.success && result.data !== undefined ? [[key, result.data]] : [];
    }),
  ) as DiveFields;
}
