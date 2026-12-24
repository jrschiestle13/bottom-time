import { pressure, waterTemperature } from "./dive";
import { isNumber, type Loose, number, object, plausible } from "./loose";
import { roundDegrees } from "./places";
import { highest, lowest } from "./profile";
import { metersPerDegree } from "./route";
import { isDepth, isRoute, type Readings, type ReadResult, type Series } from "./source";

const SCUBA = 51;

/**
 * Reads one file from the Suunto app's JSON export, or gives undefined if it is something else. The
 * format and its traps: docs/research.md.
 */
export function readSuunto(file: unknown, original: string): ReadResult | undefined {
  const log = object(object(file)?.DeviceLog);
  const header = object(log?.Header);
  if (!log || !header) return undefined;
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

  const depth = readings(during, ({ Depth }) =>
    // One absurd reading mustn't cost the whole profile.
    isNumber(Depth) && isDepth(Depth) ? Depth : undefined,
  );
  const temperature = readings(during, ({ Temperature }) => {
    const value = celsius(Temperature);
    return waterTemperature.safeParse(value).success ? value : undefined;
  });
  const tanks = tankReadings(during);
  const route = readRoute(during);
  // At the surface it says 0, which isn't the end of a no-deco dive.
  const noDeco = readings(during, (sample) => {
    const { NoDecTime } = sample;
    return isUnderwater(sample) && isNumber(NoDecTime) && NoDecTime >= 0 ? NoDecTime : undefined;
  });
  const stops = safetyStops(during);
  // Written once, after surfacing.
  const routeMeters = positive(
    samples.find(({ DiveRouteDistance }) => isNumber(DiveRouteDistance))?.DiveRouteDistance,
  );

  const temperatures = object(header.Temperature);
  // The summary also covers the time after surfacing, so it is only for files without readings. Its two are
  // swapped, so take them as they are and not by name.
  const recorded = [celsius(temperatures?.Min), celsius(temperatures?.Max)].filter(isNumber);
  const waterTemperatures = temperature?.values ?? recorded;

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
    ...(route && routeMeters && isRoute(routeMeters) && { routeMeters }),
    ...(noDeco && { noDecoSeconds: noDeco }),
    ...(stops.length > 0 && { safetyStops: stops }),
  };
  return { found: [{ source: { kind: "suunto", key, fields }, series, original }] };
}

const positive = (value: unknown) => (isNumber(value) && value > 0 ? value : undefined);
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
      if (!sample || !time) return [];
      // Added in place: copying an object made for the purpose can take hundreds of times its size.
      return [Object.assign(sample, { seconds: (time.instant - start) / 1000 })];
    })
    .sort((a, b) => a.seconds - b.seconds);
}

/** Waves count for a little depth, so a swim back at the surface isn't under water. */
const isUnderwater = ({ Depth }: Sample) => isNumber(Depth) && Depth > 1 && isDepth(Depth);
const lastUnderwater = (samples: Sample[]) => samples.findLast(isUnderwater)?.seconds ?? 0;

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
    const point = routePoint(DiveRoute);
    if (!point) continue;
    route.seconds.push(seconds);
    route.east.push(point.east);
    route.north.push(point.north);
  }
  return route.seconds.length > 0 ? route : undefined;
}

function routePoint(value: unknown) {
  const { X, Y } = object(value) ?? {};
  if (!isNumber(X) || !isNumber(Y) || !isRoute(X) || !isRoute(Y)) return undefined;
  return { east: X, north: Y };
}

/** Below this, the diver has left the stop. The watch asks for one after going below it, too. */
const LEFT_STOP = 10;

/** The watch says over and over that it is at a stop, and once that the stop is done. One that was cut short has no end. */
function safetyStops(samples: Sample[]) {
  const stops: { from: number; to: number }[] = [];
  let from: number | undefined;
  for (const { seconds, Depth, DiveEvents } of samples) {
    if (isNumber(Depth) && isDepth(Depth) && Depth > LEFT_STOP) from = undefined;
    const events = object(DiveEvents);
    const state = object(events?.State)?.Type;
    if (state === "At Safety Stop") from ??= seconds;
    if (state === "Safety Stop Ahead") from = undefined;
    const notice = object(events?.Notify);
    if (notice?.Type !== "Stop done" || notice.Active !== true) continue;
    if (from !== undefined && seconds > from) stops.push({ from, to: seconds });
    from = undefined;
  }
  return stops.slice(0, 20);
}

/** Longer after the end of the route, the diver may be on a boat and far away. */
const SOON_SECONDS = 5 * 60;

/**
 * Where the route starts. Without a position by then the watch writes 0, 0. Satellites are found again after surfacing,
 * and how far the route had come by then leads back to the start.
 */
function readOrigin(samples: Sample[]) {
  for (const { DiveRouteOrigin } of samples) {
    const { Latitude, Longitude } = object(DiveRouteOrigin) ?? {};
    const origin = position(Latitude, Longitude);
    if (origin) return origin;
  }
  let way: ReturnType<typeof routePoint>;
  let cameHere = 0;
  for (const { seconds, DiveRoute, Latitude, Longitude } of samples) {
    const point = routePoint(DiveRoute);
    if (point) [way, cameHere] = [point, seconds];
    // Unlike the start, these are in radians.
    const fix = position(degrees(Latitude), degrees(Longitude));
    if (!way || !fix || seconds - cameHere > SOON_SECONDS) continue;
    const perDegree = metersPerDegree(fix.latitude);
    const longitude = fix.longitude - way.east / perDegree.east;
    // It may have crossed the date line.
    const turn = longitude > 180 ? -360 : longitude < -180 ? 360 : 0;
    return position(fix.latitude - way.north / perDegree.north, longitude + turn);
  }
  return undefined;
}

const degrees = (radians: unknown) => (isNumber(radians) ? (radians * 180) / Math.PI : undefined);

function position(latitude: unknown, longitude: unknown) {
  if (!isNumber(latitude) || !isNumber(longitude) || (latitude === 0 && longitude === 0)) {
    return undefined;
  }
  // Half of it alone would be no use.
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return undefined;
  return { latitude: roundDegrees(latitude), longitude: roundDegrees(longitude) };
}
