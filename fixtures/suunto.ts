import type { MadeUpDive, Watch } from "./logbook.ts";

// Writes made-up dives the way a Suunto Ocean records them and the Suunto app exports them. The fields, their
// order, the times between readings and the oddities are those of real exports. Every value is worked out here
// from `logbook.ts`, or is a round number.

/** Seconds between readings of the depth, and of what is written with it. */
const STEP = 10;
/** Seconds the watch keeps recording after surfacing. */
const ON_THE_SURFACE = 300;
/** Seconds after surfacing until satellites are found again. */
const UNTIL_SATELLITES = 90;
const METRES_PER_DEGREE = 111_320;
/** Seconds after the minute that every recording starts, to test that they aren't lost. */
const START_SECOND = 37.25;
const SCUBA = 51;
const DEVICE = {
  Info: { BatteryDesignCapacity: 2000, BatteryFullCapacity: 2000, HW: "SYNTHETIC", SW: "0.0.0" },
  Name: "My watch",
  SerialNumber: "SYNTHETIC-0001",
};

export const round = (value: number, digits = 0) => Number(value.toFixed(digits));
const kelvin = (celsius: number) => round(celsius + 273.15, 2);
const pascal = (bar: number) => Math.round(bar * 100_000);
const radians = (degrees: number) => (degrees * Math.PI) / 180;
const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const between = (low: number, value: number, high: number) => Math.max(low, Math.min(high, value));

type WatchDive = Required<
  Pick<
    MadeUpDive["dive"],
    | "date"
    | "entryTime"
    | "utcOffsetMinutes"
    | "latitude"
    | "longitude"
    | "maxDepthMeters"
    | "durationSeconds"
    | "minWaterTempCelsius"
    | "maxWaterTempCelsius"
  >
>;

/** Depth in metres at any second: down quickly, up slowly, a stop at 5 m, then the surface. */
function depthOf(dive: WatchDive) {
  const max = dive.maxDepthMeters;
  const stop = Math.min(5, max * 0.4);
  const shape: [at: number, depth: number][] = [
    [0, 0],
    [0.12, max],
    [0.3, max * 0.88],
    [0.55, max * 0.62],
    [0.8, Math.max(stop, max * 0.35)],
    [0.88, stop],
    [0.96, stop],
    [1, 0],
  ];
  return (second: number) => {
    const at = second / dive.durationSeconds;
    if (at >= 1) return 0;
    const next = shape.findIndex(([end]) => end > at);
    const [[from, a], [to, b]] = [shape[next - 1] ?? [0, 0], shape[next] ?? [1, 0]];
    const wobble = at > 0.12 && at < 0.85 ? Math.sin(second / 47) * 0.4 : 0;
    return Math.min(max, a + ((b - a) * (at - from)) / (to - from) + wobble);
  };
}

/** Water temperature at every second. The sensor takes minutes to follow, and cools down in the wind afterwards. */
function temperatures(dive: WatchDive, depthAt: (second: number) => number): number[] {
  const { minWaterTempCelsius: coldest, maxWaterTempCelsius: warmest } = dive;
  let felt = 0;
  const lagging: number[] = [];
  for (let second = 0; second <= dive.durationSeconds; second++) {
    felt += (depthAt(second) - felt) / 180;
    lagging.push(felt);
  }
  const most = Math.max(...lagging);
  const result = lagging.map((depth) => round(warmest - ((warmest - coldest) * depth) / most, 2));
  const last = result.at(-1) ?? warmest;
  for (let second = 1; second <= ON_THE_SURFACE; second++) {
    result.push(round(last + ((coldest - 0.7 - last) * second) / ON_THE_SURFACE, 2));
  }
  return result;
}

/** Where the diver is, in metres east and north of the start: most of a loop. */
function position(route: NonNullable<Watch["route"]>, progress: number) {
  const angle = progress * Math.PI * 1.9;
  return {
    east: (route.east / 2) * (1 - Math.cos(angle)),
    north: (route.north / 2) * Math.sin(angle),
  };
}

/** Local time at the dive site with its offset, as the watch writes it, and in UTC, as satellites give it. */
function clock(dive: WatchDive) {
  const start = Date.parse(`${dive.date}T${dive.entryTime}:00.000Z`) + START_SECOND * 1000;
  const offset = Math.abs(dive.utcOffsetMinutes);
  const pad = (value: number) => String(value).padStart(2, "0");
  const zone = `${dive.utcOffsetMinutes < 0 ? "-" : "+"}${pad(Math.floor(offset / 60))}:${pad(offset % 60)}`;
  const write = (seconds: number, minutes: number, end: string) =>
    new Date(start + Math.round(seconds * 1000) - minutes * 60_000).toISOString().replace("Z", end);
  return {
    local: (seconds: number) => write(seconds, 0, zone),
    utc: (seconds: number) => write(seconds, dive.utcOffsetMinutes, "+00:00"),
  };
}

/** What an importer should find in the file, in the app's own units. */
export interface Expected {
  file: string;
  startedAt: string;
  durationSeconds: number;
  maxDepthMeters: number;
  avgDepthMeters: number;
  minWaterTempCelsius: number;
  maxWaterTempCelsius: number;
  tank?: { startBar: number; endBar: number };
  entry?: { latitude: number; longitude: number };
  route?: { points: number; eastMost: number; northMost: number };
}

type Entry = Record<string, unknown>;

/** In seconds. The watch counts no further than 6000, and says 0 once the dive is over. */
function noDeco(depth: number, second: number) {
  if (depth <= 1 && second > 60) return 0;
  return depth > 10 ? Math.round(between(300, 25_200 / (depth - 9), 6000)) : 6000;
}

/** The entries of all sensors together. Some are written a little late, so they are slightly out of order. */
function recorder(local: (seconds: number) => string) {
  const entries: { place: number; entry: Entry }[] = [];
  return {
    add: (seconds: number, values: Entry, late = 0) =>
      entries.push({
        place: seconds + late,
        entry: { ...values, TimeISO8601: local(seconds) },
      }),
    all: () => entries.toSorted((a, b) => a.place - b.place).map(({ entry }) => entry),
  };
}

/** One dive the way the Suunto app exports it. Formats and traps: docs/research.md. */
export function suuntoFile(made: MadeUpDive): { content: string; expected: Expected } | undefined {
  const { watch } = made;
  if (!watch) return undefined;
  const dive = made.dive as WatchDive;
  const { tank, route } = watch;
  const surfaced = dive.durationSeconds;
  const stopped = surfaced + ON_THE_SURFACE + 2;
  /** Seconds between readings of the sensors that write every second. */
  const every = watch.everySecond ? 1 : STEP;

  const { local, utc } = clock(dive);
  const { add, all } = recorder(local);
  const depthAt = depthOf(dive);
  const profile: number[] = [];
  for (let second = 0; second < surfaced; second += STEP) profile.push(round(depthAt(second), 2));
  // The deepest reading is the one in the header, to the centimetre.
  profile[profile.indexOf(Math.max(...profile))] = dive.maxDepthMeters;
  const water = temperatures(dive, depthAt);

  // Without a position the watch writes 0, 0, and still calls the quality good.
  add(0, {
    DiveRouteOrigin: {
      Altitude: 0,
      Latitude: route ? dive.latitude : 0,
      Longitude: route ? dive.longitude : 0,
    },
    DiveRouteQuality: 1,
    QualityFeatures: [1, 0, 250.5, 12, 0.5, 0, 3, 100, 0, 1, 0, 20.25],
  });
  add(0, { MaxSurfacePressure: 101_400, MinSurfacePressure: 101_200, SurfacePressure: 101_300 });
  add(0.02, { DiveEvents: { DiveStatus: true } });
  add(0.02, { DiveEvents: { DiveState: "Diving" } });
  add(0.04, { DiveEvents: { GasSwitch: { GasNumber: 0 } } });
  add(0, { Events: [{ ArrayBegin: 0, Lap: { Type: "Start" } }] }, 0.05);
  add(0, { Events: [{ Activity: { ActivityType: SCUBA, CustomModeId: "51" } }] }, 0.05);

  // Every ten seconds: the depth, and what the watch works out from it. That part is only roughly right.
  const breathed = profile.map((depth) => 1 + depth / 10);
  const allBreathed = mean(breathed) * breathed.length;
  let used = 0;
  let startBar: number | undefined;
  let endBar = 0;
  let load = 0;
  const isNight = Number(dive.entryTime.slice(0, 2)) >= 18;
  const addDepth = (second: number, depth: number, bar: number | undefined) => {
    load += (depth - load) / 120;
    const isUnder = depth > 1;
    const light = (isUnder ? 20_000 / (1 + depth) : 25_000) * (isNight ? 0.001 : 1);
    add(second + 0.2, {
      AmbientIlluminance: round(light, 1),
      BrightnessDisplayIntensity: isUnder ? 0.3 : 1,
      Ceiling: 0,
      Cylinders: [0, 1, 2, 3, 4].map((GasNumber) => ({
        // The watch always lists five, whether or not anything is paired with them.
        GasNumber,
        GasTime: 0,
        Pressure: GasNumber === 0 && bar !== undefined ? pascal(bar) : null,
        Pressure2: null,
        Ventilation: 0,
      })),
      Depth: depth,
      DeviceInternalAbsPressure: 101_500 + round(20 * Math.sin(second / 60), 1),
      DeviceInternalTemperature: kelvin((water[second] ?? 0) + 0.7),
      NoDecTime: noDeco(depth, second),
      RtGradientFactors: {
        gf99: isUnder ? -100 : Math.round(load * 1.5),
        gfLeadingTissue: Math.min(4, Math.floor(second / 600)),
        gfSurface: Math.round(load * 3),
      },
      TimeToSurface: Math.round(depth * 6),
    });
  };
  for (const [index, depth] of profile.entries()) {
    used += breathed[index] ?? 0;
    if (tank) endBar = round(tank.start - ((tank.start - tank.end) * used) / allBreathed, 2);
    startBar ??= endBar;
    addDepth(index * STEP, depth, tank && endBar);
  }
  // The tank is still paired, and the regulator gets purged.
  for (let second = profile.length * STEP; second < stopped - 2; second += STEP) {
    const isPurged = second > surfaced + ON_THE_SURFACE - 60;
    addDepth(second, 0, tank && (isPurged ? 0.2 : endBar - 2));
  }

  // Every second: the water, the pressure, and on the surface also the speed over it.
  const satellites = surfaced + UNTIL_SATELLITES;
  const { east: exitEast, north: exitNorth } = route ? position(route, 1) : { east: 0, north: 0 };
  let swum = 0;
  /** What a thermometer read during the dive, as far as the file says. */
  const during: number[] = [];
  for (let second = 8; second < stopped - 1; second += every) {
    const isUp = second > surfaced;
    const isFound = second > satellites + 5;
    if (isFound) swum += 0.2 * every;
    const temperature = water[second] ?? 0;
    if (!isUp) during.push(temperature);
    add(
      second + 0.1,
      {
        AbsPressure: Math.round(101_300 + depthAt(second) * 10_050),
        Altitude: isFound ? round(1 + Math.sin(second / 9), 1) : null,
        Cadence: null,
        Distance: isFound ? Math.round(swum) : null,
        Power: null,
        SeaLevelPressure: null,
        Speed: isFound ? round(0.2 + 0.1 * Math.sin(second / 5), 2) : null,
        Temperature: kelvin(temperature),
        VerticalSpeed: isUp ? round(0.05 * Math.sin(second / 4), 2) : null,
      },
      // Written after the depth of the same moment, or even the next one.
      0.3,
    );
  }
  for (let second = 8; second < stopped - 1; second += every * 4) {
    const BatteryCharge = round(0.86 - (0.05 * second) / stopped, 2);
    add(second + 0.1, { BatteryCharge, BatteryCurrent: -0.01, BatteryVoltage: 4.25 }, 0.4);
  }

  // The route, in metres from where it began. It goes on for a while after surfacing. The numbers have the long tails
  // of short binary ones.
  const track: { X: number; Y: number }[] = [];
  // Up and down counts too.
  let length = 0;
  if (route) {
    let before: { X: number; Y: number; Z: number } | undefined;
    for (let second = 21; second < surfaced + 60; second += every) {
      const now = position(route, Math.min(1, second / surfaced));
      const X = Math.fround(now.east);
      const Y = Math.fround(now.north);
      // The route's own depth drifts away from the real one.
      const Z = Math.fround(-depthAt(second) * 1.06 - 0.15);
      if (second < surfaced) track.push({ X, Y });
      if (before) length += Math.hypot(X - before.X, Y - before.Y, Z - before.Z);
      before = { X, Y, Z };
      add(second + 0.7, { DiveRoute: { X, Y, Z } });
    }
  }
  add(surfaced + 61, { DiveRouteDistance: length });

  // What the watch announced. "At Safety Stop" comes again whenever the diver was out of its range.
  const announce = (seconds: number, event: Entry) => add(seconds, { DiveEvents: event });
  const seconds = Array.from({ length: surfaced }, (_, second) => second);
  const deep = seconds.find((second) => depthAt(second) > 10);
  const atStop = seconds.findLast((second) => depthAt(second) > 6);
  if (deep !== undefined && atStop !== undefined) {
    announce(deep, { State: { Active: true, Type: "Safety Stop Ahead" } });
    announce(atStop, { State: { Active: true, Type: "At Safety Stop" } });
    announce(atStop + 45.3, { State: { Active: true, Type: "At Safety Stop" } });
    announce(atStop + 180, { Notify: { Active: true, Type: "Stop done" } });
    announce(atStop + 190.01, { Notify: { Active: false, Type: "Stop done" } });
  }
  // Up for a moment, and under once more.
  announce(surfaced - 3, { DiveState: "Recovering" });
  announce(surfaced - 2, { DiveState: "Diving" });
  announce(surfaced + 2, { DiveState: "Recovering" });

  // Back on the surface, satellites are found again. The first fix is poor. These are in radians, and are not quite
  // where the route says that it ended.
  for (let second = satellites; second < stopped - 1; second += every) {
    const good = second - satellites;
    const EHPE = Math.max(4, 45 - good * 2);
    add(second + 0.3, {
      EHPE,
      EVPE: Math.round(EHPE * 1.4),
      NumberOfSatellites: Math.min(24, 4 + Math.floor(good / 3)),
      Satellite5BestSNR: round(Math.min(32, 8 + good / 2), 1),
    });
    if (good % (every * 4) > 0) continue;
    const latitude = dive.latitude + (exitNorth + 8 + EHPE / 9) / METRES_PER_DEGREE;
    const metresPerDegree = METRES_PER_DEGREE * Math.cos(radians(dive.latitude));
    add(second + 0.3, {
      GPSAltitude: round(1 + EHPE / 10, 1),
      Latitude: radians(latitude),
      Longitude: radians(dive.longitude + (exitEast - 8) / metresPerDegree),
      UTC: utc(second),
    });
  }

  announce(stopped - 0.6, { DiveState: "Idling" });
  announce(stopped - 0.6, { DiveStatus: false });
  add(stopped - 0.5, { Events: [{ ArrayBegin: 0, Pause: { State: true } }] });
  add(stopped - 0.1, { Events: [{ ArrayBegin: 0, Lap: { Type: "Stop" } }] });

  const average = round(mean(profile), 2);
  const summary = {
    max: dive.maxDepthMeters,
    average,
    // With the time on the surface.
    averageOfAll: round((average * surfaced) / stopped, 2),
    // The summary of the temperatures counts the time out of the water too.
    coldest: kelvin(Math.min(...water)),
    warmest: kelvin(Math.max(...water)),
    distance: Math.round(swum),
    diveTime: surfaced + 0.4,
    duration: stopped + 0.875,
    climb: watch.climb ?? null,
    feeling: watch.feeling ?? null,
  };
  const log = {
    Header: header(local(0), summary),
    Samples: [],
    Windows: ["Dive", "Activity", "Move"].map((type) => ({
      Window: window(type, summary),
      TimeISO8601: local(stopped),
    })),
    Device: DEVICE,
  };
  const samples = all().map((entry) => JSON.stringify(entry));

  return {
    // The app writes all of it on one line. One for each entry shows better what a change did.
    content: `${JSON.stringify({ DeviceLog: log }).replace('"Samples":[]', () => `"Samples":[\n${samples.join(",\n")}\n]`)}\n`,
    expected: {
      file: `${watch.file}.json`,
      startedAt: local(0),
      durationSeconds: dive.durationSeconds,
      maxDepthMeters: dive.maxDepthMeters,
      avgDepthMeters: average,
      minWaterTempCelsius: Math.min(...during),
      maxWaterTempCelsius: Math.max(...during),
      ...(tank && startBar !== undefined && { tank: { startBar, endBar } }),
      ...(route && {
        entry: { latitude: dive.latitude, longitude: dive.longitude },
        route: {
          points: track.length,
          eastMost: Math.max(...track.map(({ X }) => X)),
          northMost: Math.max(...track.map(({ Y }) => Y)),
        },
      }),
    },
  };
}

interface Summary {
  max: number;
  average: number;
  averageOfAll: number;
  coldest: number;
  warmest: number;
  distance: number;
  diveTime: number;
  duration: number;
  climb: number | null;
  feeling: number | null;
}

/** Time in each zone of some measure. Always there, and never used by a dive. */
const zones = (count: number, limits: (number | null)[]) =>
  Object.fromEntries(
    Array.from({ length: count }, (_, index) => [
      [`Zone${index + 1}Duration`, 0],
      ...(index > 0 ? [[`Zone${index + 1}LowerLimit`, limits[index - 1] ?? null]] : []),
    ]).flat(),
  );

/** The watch uses the same header for every sport, so most of this says nothing about a dive. */
const header = (start: string, dive: Summary) => ({
  // In quotes in the real files too.
  Activity: "null",
  ActivityType: SCUBA,
  Altitude: { Max: 2, Min: 0 },
  // Empty in some real files, along with the descent.
  Ascent: dive.climb,
  AscentTime: dive.climb,
  DateTime: start,
  Depth: { Max: dive.max },
  DepthAverage: dive.average,
  Descent: dive.climb,
  DescentTime: dive.climb,
  Device: DEVICE,
  DeviceLocation: "Unspecified",
  Distance: dive.distance,
  DiveInWorkout: 1,
  DiveTime: dive.diveTime,
  DiveTimeMax: Math.ceil(dive.diveTime + 1),
  DownhillCount: null,
  DownhillDescent: null,
  DownhillDistance: null,
  DownhillDuration: null,
  DownhillGrade: { Avg: null, Max: null },
  DownhillMaxDescent: null,
  DownhillMaxLength: null,
  DownhillSpeed: { Avg: null, Max: null },
  Duration: dive.duration,
  EPOC: 0,
  Energy: 1_000_000,
  Feeling: dive.feeling,
  FitnessAge: null,
  FitnessAgeClassification: "NotAvailable",
  HrZones: zones(5, [2, 2.25, 2.5, 2.75]),
  IsSupervised: false,
  MAXVO2: null,
  MaxDepthAverage: dive.max,
  MoveType: null,
  Notes: "",
  PauseDuration: 0,
  PeakTrainingEffect: 1,
  Personal: { MaxHR: 3 },
  PoolLength: 25,
  PoolLengths: 0,
  PowerZones: zones(5, []),
  RecoveryTime: 0,
  Settings: {
    AltiBaroProfile: "Barometer",
    AutoLap: { Distance: null, Duration: null, Enabled: false },
    AutoPause: { Enabled: false },
    BikePodUsed: false,
    EnabledNavigationSystems: null,
    FootPodAutoCalib: { Coeff: 1, Used: false },
    FootPodUsed: false,
    FusedAltiUsed: false,
    HrUsed: false,
    PowerPodUsed: false,
    SgeeEpoTimestamp: "2026-01-01T00:00:00.000+00:00",
    UserOwned: false,
  },
  SpeedZones: zones(5, []),
  StepCount: null,
  StepCountSupervised: null,
  Targets: {
    Distance: null,
    Duration: null,
    HeartRateZone: "None",
    PowerZone: "None",
    SpeedZone: "None",
    ZoneSenseZones: "None",
  },
  // Min and Max are the wrong way round in the real files too, as is the spelling below.
  Temperature: { Max: dive.coldest, Min: dive.warmest },
  TraingingLoadPeak: null,
  VerticalSpeed: 0.01,
  // The same on every watch seen.
  ZoneSenseZones: zones(3, [0.2, 0.5]),
});

/** The summary once more. Of the three only "Move" fills in everything. Here Min and Max are right. */
function window(type: string, dive: Summary) {
  const isMove = type === "Move";
  const only = (value: number) => (isMove ? value : null);
  const none = [{ Avg: null, Max: null, Min: null }];
  return {
    ActivityId: SCUBA,
    Altitude: [{ Avg: only(1), Max: only(2), Min: only(0) }],
    Ascent: only(0),
    AscentTime: only(0),
    Cadence: none,
    Depth: [{ Avg: dive.averageOfAll, Max: dive.max, Min: 0 }],
    DepthAverage: only(dive.average),
    Descent: only(0),
    DescentMax: only(0),
    DescentTime: only(0),
    Distance: dive.distance,
    DistanceMax: dive.distance,
    DiveAscentSpeedMax: 9,
    DiveDescentSpeedMax: 18,
    DiveInWorkout: 1,
    DiveRecoveryTime: ON_THE_SURFACE,
    DiveTime: dive.diveTime,
    DiveTimeMax: Math.ceil(dive.diveTime + 1),
    DownhillGrade: [{ Avg: only(0), Max: null, Min: null }],
    Duration: round(dive.duration, 1),
    Energy: only(1_000_000),
    HR: none,
    IntervalLoopNum: null,
    IntervalNotes: "",
    IntervalType: null,
    MaxDepthAverage: only(dive.max),
    Power: none,
    RecoveryTime: only(0),
    Speed: [{ Avg: only(0.01), Max: only(0.3), Min: only(0) }],
    StrokeRate: none,
    Strokes: none,
    SwimStyle: null,
    SwimTurnStartTime: only(0),
    SwimTurnStopTime: only(0),
    Swolf: none,
    Temperature: [
      {
        Avg: round((dive.coldest + dive.warmest) / 2, 2),
        Max: dive.warmest,
        Min: dive.coldest,
      },
    ],
    Type: type,
    VerticalSpeed: [{ Avg: only(0), Max: only(0.05), Min: only(-0.05) }],
  };
}

/** An activity from the same watch that isn't a dive. */
export const runFile = () =>
  `${JSON.stringify({
    DeviceLog: {
      Header: {
        ActivityType: 3,
        DateTime: "2026-03-14T06:30:00.000-04:00",
        Duration: 1800,
        Device: DEVICE,
      },
      Samples: [],
    },
  })}\n`;
