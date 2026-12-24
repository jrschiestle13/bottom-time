import type { DiveFields } from "../src/core/dive.ts";

/** What the watch would have recorded, for dives that have a Suunto file. */
export interface Watch {
  file: string;
  /** Seconds past `entryTime`. */
  startSecond: number;
  serial: string;
  /** Pressures in bar, when a tank sensor was paired. */
  tank?: { start: number; end: number };
  /** Size of the swim in metres, when the watch recorded a route. */
  route?: { east: number; north: number };
}

/** What only the SSI app knows. Its own times are rounded, and a few minutes off the watch's. */
export interface Ssi {
  minutesLate?: number;
  animals?: number[];
  site?: number;
  gas?: { oxygenPercent: number };
  tank?: { typeId: 19 | 20; litres: number; start: number; end: number };
  weightKg?: number;
  center?: string;
}

export interface MadeUpDive {
  dive: DiveFields;
  watch?: Watch;
  ssi?: Ssi;
}

/**
 * An invented diver's logbook. The sites are real, public and approximately placed; the dives never
 * happened. Oldest first, as someone would have lived it, though not everything has a date.
 */
export const logbook: MadeUpDive[] = [
  // Barely remembered.
  { dive: {} },
  { dive: { date: "2009", notes: "Somewhere warm. The first one." } },
  { dive: { date: "2009", siteName: "The house reef" } },
  { dive: { siteName: "A quarry", notes: "Cold. No idea when this was." } },
  { dive: { date: "2010-07", siteName: "Shark Point", maxDepthMeters: 18 } },
  { dive: { date: "2011", siteName: "White Rock", durationSeconds: 2700, rating: 4 } },
  {
    dive: {
      date: "2011-02-14",
      siteName: "Chumphon Pinnacle",
      latitude: 10.1748,
      longitude: 99.7787,
      maxDepthMeters: 27,
      notes: "Whale shark for about ten seconds.",
      rating: 5,
    },
  },

  // From SSI only: tidy, but no profile.
  ssiOnly("2014-05-03", "09:30", "Blue Corner", 7.1339, 134.2207, 24.1, 47, 28, 29, 5, {
    site: 9001,
    animals: [9101, 9104],
  }),
  ssiOnly("2014-05-03", "13:10", "German Channel", 7.0757, 134.2487, 19.4, 55, 28, 29, 5, {
    site: 9002,
    animals: [9102],
  }),
  ssiOnly("2014-05-04", "10:00", "Chandelier Cave", 7.3389, 134.4711, 9.8, 38, 26, 28, 3, {
    site: 9003,
  }),
  ssiOnly("2016-09-18", "08:45", "SS Thistlegorm", 27.8142, 33.9208, 29.6, 44, 26, 27, 5, {
    site: 9004,
    animals: [9103],
    gas: { oxygenPercent: 32 },
    tank: { typeId: 20, litres: 12, start: 205, end: 60 },
    center: "Made Up Divers",
  }),
  ssiOnly("2016-09-18", "11:20", "Shark and Yolanda Reef", 27.7236, 34.2589, 21.7, 52, 26, 27, 4, {
    site: 9005,
    animals: [9101, 9103],
  }),
  ssiOnly("2017-08-06", "14:00", "Zenobia", 34.8953, 33.6553, 31.2, 41, 20, 27, 4, { site: 9006 }),
  ssiOnly("2018-03-11", "10:15", "Lake Weissensee", 46.7067, 13.3275, 11, 24, 0, 2, 4, {
    site: 9007,
    weightKg: 12,
    tank: { typeId: 19, litres: 15, start: 200, end: 110 },
  }),
  ssiOnly("2019-06-22", "09:00", "Point Lobos", 36.5211, -121.9429, 19.5, 39, 11, 12, 4, {
    site: 9008,
    animals: [9105],
    weightKg: 10,
  }),
  ssiOnly("2019-06-22", "11:45", "Monastery Beach", 36.5247, -121.927, 16.2, 42, 11, 12, 3, {
    site: 9009,
  }),
  {
    dive: {
      date: "2021-12",
      siteName:
        "The long swim-through past the second sand chute at the southern end of Santa Rosa Wall",
      latitude: 20.3528,
      longitude: -87.0268,
      maxDepthMeters: 24,
      durationSeconds: 3120,
      notes: "Drift. Nobody could agree what this one is called.",
    },
  },
  { dive: { date: "2022-04-30", siteName: "Îlot aux Bénitiers 🐠", minWaterTempCelsius: 27 } },

  // The watch and SSI both have these. They should end up as one dive each.
  both("2026-03-12", "10:05", -240, "Hilma Hooker", 12.1044, -68.2889, 30.1, 44, 26.9, 27.6, 4, {
    watch: { file: "bonaire-1-tank-and-route", tank: { start: 208, end: 74 }, route: [140, 90] },
    ssi: { site: 9010, minutesLate: 2, animals: [9101], weightKg: 6 },
    notes: "Down the buoy line, twice round the wreck.",
  }),
  both("2026-03-12", "11:58", -240, "Salt Pier", 12.0834, -68.2816, 17.8, 63, 26.8, 27.9, 5, {
    watch: { file: "bonaire-2-hour-later", tank: { start: 201, end: 58 }, route: [120, 160] },
    ssi: { site: 9011, minutesLate: -5, animals: [9101, 9104, 9106] },
    notes: "Squid under the pier on the way back.",
  }),
  both("2026-08-02", "14:20", 0, "Silfra", 64.2559, -21.1161, 16.8, 36, 2.4, 2.9, 5, {
    watch: { file: "silfra-no-tank-no-route" },
    ssi: { site: 9012, minutesLate: 0, weightKg: 14 },
    notes: "Could see the whole way to the far end.",
  }),

  // From the watch only.
  // Evening in Hawaii is already tomorrow in UTC.
  both(
    "2026-10-09",
    "18:41",
    -600,
    "Garden Eel Cove",
    19.7357,
    -156.0545,
    11.6,
    48,
    25.8,
    26.2,
    5,
    {
      watch: { file: "kona-night-tomorrow-in-utc", tank: { start: 212, end: 91 }, route: [25, 20] },
    },
  ),
  both("2026-11-21", "07:52", 600, "SS Yongala", -19.3044, 147.6219, 28.4, 40, 25.1, 26, 5, {
    watch: { file: "yongala-south-of-the-equator", route: [70, 110] },
  }),

  // Typed in later, by someone in a hurry.
  { dive: { date: "2026-12-05", siteName: "Blue Heron Bridge", durationSeconds: 5400 } },
  { dive: { date: "2026-12-06", siteName: "Blue Heron Bridge", durationSeconds: 5100 } },
  { dive: { date: "2026-12-06", entryTime: "19:30", siteName: "Blue Heron Bridge", rating: 5 } },
  {
    dive: {
      date: "2026-12-12",
      siteName: "Vortex Spring",
      latitude: 30.7705,
      longitude: -85.9507,
      minWaterTempCelsius: 20,
      maxWaterTempCelsius: 20,
    },
  },
  { dive: { date: "2026-12-13", siteName: "The pool", maxDepthMeters: 3, rating: 1 } },
];

function ssiOnly(
  date: string,
  entryTime: string,
  siteName: string,
  latitude: number,
  longitude: number,
  maxDepthMeters: number,
  minutes: number,
  minWaterTempCelsius: number,
  maxWaterTempCelsius: number,
  rating: number,
  ssi: Ssi,
): MadeUpDive {
  return {
    dive: {
      date,
      entryTime,
      siteName,
      latitude,
      longitude,
      maxDepthMeters,
      durationSeconds: minutes * 60,
      minWaterTempCelsius,
      maxWaterTempCelsius,
      rating,
    },
    ssi,
  };
}

function both(
  date: string,
  entryTime: string,
  utcOffsetMinutes: number,
  siteName: string,
  latitude: number,
  longitude: number,
  maxDepthMeters: number,
  minutes: number,
  minWaterTempCelsius: number,
  maxWaterTempCelsius: number,
  rating: number,
  from: {
    watch: { file: string; tank?: Watch["tank"]; route?: [east: number, north: number] };
    ssi?: Ssi;
    notes?: string;
  },
): MadeUpDive {
  const { file, tank, route } = from.watch;
  return {
    dive: {
      date,
      entryTime,
      utcOffsetMinutes,
      siteName,
      latitude,
      longitude,
      maxDepthMeters,
      durationSeconds: minutes * 60 + 17,
      minWaterTempCelsius,
      maxWaterTempCelsius,
      rating,
      ...(from.notes && { notes: from.notes }),
    },
    watch: {
      file,
      startSecond: 23,
      serial: "SYNTHETIC-0001",
      ...(tank && { tank }),
      ...(route && { route: { east: route[0], north: route[1] } }),
    },
    ...(from.ssi && { ssi: from.ssi }),
  };
}
