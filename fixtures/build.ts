import type { MadeUpDive, Ssi, Watch } from "./logbook.ts";

/** Seconds between readings. The real watch is about this coarse for depth. */
const STEP = 10;
/** How long the watch keeps recording after surfacing. */
const ON_THE_SURFACE = 300;
const METRES_PER_DEGREE = 111_320;
/** Seconds after the minute that every recording starts, to test that they aren't lost. */
const START_SECOND = 37.25;
const DEVICE = { Name: "My watch", SerialNumber: "SYNTHETIC-0001" };

const round = (value: number, digits = 0) => Number(value.toFixed(digits));
const kelvin = (celsius: number) => round(celsius + 273.15, 2);
const pascal = (bar: number) => Math.round(bar * 100_000);
const radians = (degrees: number) => (degrees * Math.PI) / 180;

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

/** Depth in metres at each STEP: down quickly, up slowly, a stop at 5 m, then the surface. */
function depths(dive: WatchDive): number[] {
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
  const result: number[] = [];
  for (let second = 0; second < dive.durationSeconds; second += STEP) {
    const at = second / dive.durationSeconds;
    const next = shape.findIndex(([end]) => end > at);
    const [[from, a], [to, b]] = [shape[next - 1] ?? [0, 0], shape[next] ?? [1, 0]];
    const wobble = at > 0.12 && at < 0.85 ? Math.sin(second / 47) * 0.4 : 0;
    result.push(round(Math.min(max, a + ((b - a) * (at - from)) / (to - from) + wobble), 2));
  }
  // The deepest reading is the one in the header, to the centimetre.
  result[result.indexOf(Math.max(...result))] = max;
  return result;
}

const mean = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;

/** Where the diver is, in metres east and north of the start: most of a loop. */
function position(route: NonNullable<Watch["route"]>, progress: number) {
  const angle = progress * Math.PI * 1.9;
  return {
    X: round((route.east / 2) * (1 - Math.cos(angle)), 2),
    Y: round((route.north / 2) * Math.sin(angle), 2),
  };
}

/** Local time at the dive site with its offset, as the watch writes it. */
function timestamps(dive: WatchDive) {
  const start = Date.parse(`${dive.date}T${dive.entryTime}:00.000Z`) + START_SECOND * 1000;
  const offset = Math.abs(dive.utcOffsetMinutes);
  const pad = (value: number) => String(value).padStart(2, "0");
  const zone = `${dive.utcOffsetMinutes < 0 ? "-" : "+"}${pad(Math.floor(offset / 60))}:${pad(offset % 60)}`;
  return (seconds: number) =>
    new Date(start + Math.round(seconds * 1000)).toISOString().replace("Z", zone);
}

/** What an importer should find in the file, in the app's own units. */
interface Expected {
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

/** One dive the way the Suunto app exports it. Formats and traps: docs/research.md. */
function suuntoFile(made: MadeUpDive): { content: string; expected: Expected } | undefined {
  const { watch } = made;
  if (!watch) return undefined;
  const dive = made.dive as WatchDive;
  const { tank, route } = watch;

  const at = timestamps(dive);
  const profile = depths(dive);
  const breathed = profile.map((depth) => 1 + depth / 10);
  const allBreathed = mean(breathed) * breathed.length;
  const samples: Record<string, unknown>[] = [];
  const add = (seconds: number, values: Record<string, unknown>) =>
    samples.push({ ...values, TimeISO8601: at(seconds) });

  const cylinders = (bar: number | null) => ({
    // The watch always lists five, whether or not anything is paired with them.
    Cylinders: [0, 1, 2, 3, 4].map((GasNumber) => ({
      GasNumber,
      Pressure: GasNumber === 0 && bar !== null ? pascal(bar) : null,
    })),
  });

  // Without a position the watch writes 0, 0, and still calls the quality good.
  add(0, {
    DiveRouteOrigin: {
      Altitude: 0,
      Latitude: route ? dive.latitude : 0,
      Longitude: route ? dive.longitude : 0,
    },
    DiveRouteQuality: 1,
  });
  add(0.04, { DiveEvents: { GasSwitch: { GasNumber: 0 } } });

  let used = 0;
  let startBar: number | undefined;
  let endBar = 0;
  const temperatures: number[] = [];
  const track: { X: number; Y: number }[] = [];
  profile.forEach((depth, index) => {
    const second = index * STEP;
    used += breathed[index] ?? 0;
    if (tank) endBar = round(tank.start - ((tank.start - tank.end) * used) / allBreathed, 2);
    startBar ??= endBar;
    add(second + 0.2, {
      Ceiling: 0,
      Depth: depth,
      DeviceInternalAbsPressure: 101_300,
      ...cylinders(tank ? endBar : null),
    });

    const { minWaterTempCelsius: coldest, maxWaterTempCelsius: warmest } = dive;
    const temperature = round(warmest - ((warmest - coldest) * depth) / dive.maxDepthMeters, 2);
    temperatures.push(temperature);
    // Each sensor is written separately, and they are slightly out of order in the file.
    add(Math.max(0, second - 0.6), {
      DeviceInternalTemperature: kelvin(temperature + 4),
      Temperature: kelvin(temperature),
    });

    if (route) {
      const { X, Y } = position(route, second / dive.durationSeconds);
      track.push({ X, Y });
      // The route's own depth drifts away from the real one.
      add(second + 0.7, { DiveRoute: { X, Y, Z: round(-depth * 1.02 - 0.15, 2) } });
    }
  });

  // Back on the surface, satellites are found again. The first fix is poor, and these are in radians.
  const exit = route ? position(route, 1) : { X: 0, Y: 0 };
  const fix = (seconds: number, error: number) => {
    const latitude = dive.latitude + (exit.Y + error) / METRES_PER_DEGREE;
    const longitude =
      dive.longitude + exit.X / (METRES_PER_DEGREE * Math.cos(radians(dive.latitude)));
    add(seconds, { EHPE: error, NumberOfSatellites: error > 20 ? 4 : 10 });
    add(seconds, {
      Latitude: round(radians(latitude), 12),
      Longitude: round(radians(longitude), 12),
    });
  };
  fix(dive.durationSeconds + 8, 45);
  fix(dive.durationSeconds + 20, 6);
  // Out of the water the watch cools down, and its summary counts that too.
  const cooledTo = round(Math.min(...temperatures) - 0.7, 2);
  add(dive.durationSeconds + 25, { Temperature: kelvin(cooledTo) });
  // The tank is still paired, and the regulator gets purged.
  if (tank) {
    add(dive.durationSeconds + 30, { Depth: 0, ...cylinders(endBar - 2) });
    add(dive.durationSeconds + ON_THE_SURFACE - 10, { Depth: 0, ...cylinders(0.2) });
  }

  const average = round(mean(profile), 2);
  const coldest = Math.min(...temperatures);
  const warmest = Math.max(...temperatures);
  const header = {
    ActivityType: 51,
    DateTime: at(0),
    Depth: { Max: dive.maxDepthMeters },
    DepthAverage: average,
    Device: { Info: { HW: "SYNTHETIC", SW: "0.0.0" }, ...DEVICE },
    DiveTime: dive.durationSeconds + 0.4,
    Duration: dive.durationSeconds + ON_THE_SURFACE + 0.875,
    Notes: "",
    // Min and Max are the wrong way round in the real files too.
    Temperature: { Max: kelvin(cooledTo), Min: kelvin(warmest) },
  };

  return {
    content: `{"DeviceLog":{"Header":${JSON.stringify(header)},"Samples":[\n${samples
      .map((sample) => JSON.stringify(sample))
      .join(",\n")}\n]}}\n`,
    expected: {
      file: `${watch.file}.json`,
      startedAt: at(0),
      durationSeconds: dive.durationSeconds,
      maxDepthMeters: dive.maxDepthMeters,
      avgDepthMeters: average,
      minWaterTempCelsius: coldest,
      maxWaterTempCelsius: warmest,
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

/** An activity from the same watch that isn't a dive. */
const runFile = () =>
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

const ANIMALS = {
  9101: "green_turtle",
  9102: "manta_ray",
  9103: "napoleon_wrasse",
  9104: "grey_reef_shark",
  9105: "harbour_seal",
  9106: "caribbean_reef_squid",
};

/** The file our own export script saves: SSI's answers, untouched, under the name of each question. */
function ssiExport(logbook: MadeUpDive[]): string {
  const sites = new Map<number, string>();
  const details = logbook.flatMap(({ dive, ssi }) => {
    if (!ssi) return [];
    if (ssi.site && dive.siteName) sites.set(ssi.site, dive.siteName);
    return [{ dive, ssi }];
  });

  return `${JSON.stringify(
    {
      format: "bottom-time-ssi-export",
      version: 1,
      exportedAt: "2026-12-01T12:00:00.000Z",
      responses: {
        get_divelog: {
          logbook_sites: [...sites].map(([id, name]) => ({
            odin_dive_sites_id: id,
            odin_dive_sites_name: name,
          })),
          logbook_details: details.map(({ dive, ssi }, index) => ssiDive(dive, ssi, index + 1)),
        },
        get_wildlife_vars: {
          wildlife: {
            animal: Object.entries(ANIMALS).map(([id, title_key]) => ({ id, title_key })),
          },
        },
      },
    },
    null,
    1,
  )}\n`;
}

const wholeOrNull = (value: number | undefined) => (value === undefined ? null : round(value));

function ssiDive(dive: MadeUpDive["dive"], ssi: Ssi, number: number) {
  // How SSI writes a partial date isn't known, and filling it in would be a guess.
  if (dive.date?.length !== 10) throw new Error(`SSI dive ${number} needs a full date.`);
  const start =
    Date.parse(`${dive.date}T${dive.entryTime ?? "00:00"}:00Z`) + (ssi.minutesLate ?? 0) * 60_000;
  const [date, time] = new Date(start).toISOString().split("T");
  return {
    odin_user_log_nr: number,
    odin_user_log_dive_sites_id: ssi.site ?? null,
    odin_user_log_date: date,
    odin_user_log_entry_time: dive.entryTime ? time?.slice(0, 5) : null,
    odin_user_log_divetime:
      dive.durationSeconds === undefined ? null : Math.round(dive.durationSeconds / 60),
    odin_user_log_depth_m: dive.maxDepthMeters ?? null,
    odin_user_log_avg_depth_m: null,
    odin_user_log_watertemp_c: wholeOrNull(dive.minWaterTempCelsius),
    odin_user_log_watertemp_max_c: wholeOrNull(dive.maxWaterTempCelsius),
    odin_user_log_comment: dive.notes ?? "",
    odin_user_log_weight_kg: ssi.weightKg ?? null,
    odin_user_log_var_tanktype_id: ssi.tank?.typeId ?? null,
    odin_user_log_tank_vol_l: ssi.tank?.litres ?? null,
    odin_user_log_ean: ssi.gas !== undefined,
    odin_user_log_ean_percent: ssi.gas?.oxygenPercent ?? null,
    odin_user_log_pressure_start_bar: ssi.tank?.start ?? null,
    odin_user_log_pressure_end_bar: ssi.tank?.end ?? null,
    odin_user_log_amv_l: null,
    odin_user_log_gear_details: "",
    odin_user_log_divecenter_confirmed_name: ssi.center ?? "",
    odin_user_log_animal_ids: ssi.animals ?? [],
    odin_user_log_depthDataset: [],
    odin_user_log_tempDataset: [],
  };
}

/** Every generated file, by its path inside fixtures/. */
export function buildFiles(logbook: MadeUpDive[]): Map<string, string> {
  const files = new Map<string, string>();
  const expected: Expected[] = [];
  for (const made of logbook) {
    const suunto = suuntoFile(made);
    if (!suunto) continue;
    files.set(`suunto/${suunto.expected.file}`, suunto.content);
    expected.push(suunto.expected);
  }
  files.set("suunto/not-a-dive.json", runFile());
  files.set("suunto-expected.json", `${JSON.stringify(expected, null, 2)}\n`);
  files.set("ssi/export.json", ssiExport(logbook));
  return files;
}
