import type { DiveFields } from "../src/core/dive.ts";

/** What the watch would have recorded, for dives that have a Suunto file. */
export interface Watch {
  file: string;
  /** Pressures in bar, when a tank sensor was paired. */
  tank?: { start: number; end: number };
  /** Size of the swim in metres, when the watch recorded a route. */
  route?: { east: number; north: number };
  /** As often as a real watch writes temperature and route, which makes a large file. Otherwise every 10 seconds. */
  everySecond?: boolean;
  /** Metres and seconds up and down over land, which a real watch gives for some dives and not for others. */
  climb?: number;
  /** What the diver answered when the watch asked how it was, from 1 to 5. */
  feeling?: number;
}

/** What only the SSI app knows. Its times are whole minutes, and can be a few off the watch's. */
export interface Ssi {
  minutesLate?: number;
  animals?: number[];
  site?: number;
  /** Where that site is, for a dive that doesn't say. */
  at?: [latitude: number, longitude: number];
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
  {
    dive: {
      date: "2010-07",
      siteName: "Shark Point",
      place: "Phuket",
      country: "Thailand",
      maxDepthMeters: 18,
    },
  },
  {
    dive: {
      date: "2011",
      siteName: "White Rock",
      place: "Koh Tao",
      country: "Thailand",
      durationSeconds: 2700,
      rating: 4,
    },
  },
  {
    dive: {
      date: "2011-02-14",
      siteName: "Chumphon Pinnacle",
      place: "Koh Tao",
      country: "Thailand",
      latitude: 10.1748,
      longitude: 99.7787,
      maxDepthMeters: 27,
      notes: "Whale shark for about ten seconds.",
      rating: 5,
    },
  },

  // From SSI only: mostly tidy, but no profile. The first has little more than a name.
  {
    dive: { date: "2013-08-17", siteName: "Blue Grotto", place: "Gozo", country: "Malta" },
    ssi: { site: 9013, at: [36.02, 14.27] },
  },
  {
    dive: {
      date: "2014-05-03",
      entryTime: "09:30",
      siteName: "Blue Corner",
      country: "Palau",
      latitude: 7.1339,
      longitude: 134.2207,
      maxDepthMeters: 24.1,
      durationSeconds: 2820,
      minWaterTempCelsius: 28,
      maxWaterTempCelsius: 29,
      rating: 5,
    },
    ssi: { site: 9001, animals: [9101, 9104] },
  },
  {
    dive: {
      date: "2014-05-03",
      entryTime: "13:10",
      siteName: "German Channel",
      country: "Palau",
      latitude: 7.0757,
      longitude: 134.2487,
      maxDepthMeters: 19.4,
      durationSeconds: 3300,
      minWaterTempCelsius: 28,
      maxWaterTempCelsius: 29,
      rating: 5,
    },
    ssi: { site: 9002, animals: [9102] },
  },
  {
    dive: {
      date: "2014-05-04",
      entryTime: "10:00",
      siteName: "Chandelier Cave",
      country: "Palau",
      latitude: 7.3389,
      longitude: 134.4711,
      maxDepthMeters: 9.8,
      durationSeconds: 2280,
      minWaterTempCelsius: 26,
      maxWaterTempCelsius: 28,
      rating: 3,
    },
    ssi: { site: 9003 },
  },
  {
    dive: {
      date: "2016-09-18",
      entryTime: "08:45",
      siteName: "SS Thistlegorm",
      place: "Red Sea",
      country: "Egypt",
      latitude: 27.8142,
      longitude: 33.9208,
      maxDepthMeters: 29.6,
      durationSeconds: 2640,
      minWaterTempCelsius: 26,
      maxWaterTempCelsius: 27,
      rating: 5,
    },
    ssi: {
      site: 9004,
      animals: [9103],
      gas: { oxygenPercent: 32 },
      tank: { typeId: 20, litres: 12, start: 205, end: 60 },
      center: "Made Up Divers",
    },
  },
  {
    dive: {
      date: "2016-09-18",
      entryTime: "11:20",
      siteName: "Shark and Yolanda Reef",
      place: "Red Sea",
      country: "Egypt",
      latitude: 27.7236,
      longitude: 34.2589,
      maxDepthMeters: 21.7,
      durationSeconds: 3120,
      minWaterTempCelsius: 26,
      maxWaterTempCelsius: 27,
      rating: 4,
    },
    ssi: { site: 9005, animals: [9101, 9103] },
  },
  {
    dive: {
      date: "2017-08-06",
      entryTime: "14:00",
      siteName: "Zenobia",
      place: "Larnaca",
      country: "Cyprus",
      latitude: 34.8953,
      longitude: 33.6553,
      maxDepthMeters: 31.2,
      durationSeconds: 2460,
      minWaterTempCelsius: 20,
      maxWaterTempCelsius: 27,
      rating: 4,
    },
    ssi: { site: 9006 },
  },
  {
    dive: {
      date: "2018-03-11",
      entryTime: "10:15",
      siteName: "Lake Weissensee",
      waterType: "fresh",
      purpose: "training",
      course: "Ice Diving",
      country: "Austria",
      latitude: 46.7067,
      longitude: 13.3275,
      maxDepthMeters: 11,
      durationSeconds: 1440,
      minWaterTempCelsius: 0,
      maxWaterTempCelsius: 2,
      rating: 4,
    },
    ssi: { site: 9007, weightKg: 12, tank: { typeId: 19, litres: 15, start: 200, end: 110 } },
  },
  {
    dive: {
      date: "2019-06-22",
      entryTime: "09:00",
      siteName: "Point Lobos",
      purpose: "fun",
      place: "Monterey",
      country: "United States",
      latitude: 36.5211,
      longitude: -121.9429,
      maxDepthMeters: 19.5,
      durationSeconds: 2340,
      minWaterTempCelsius: 11,
      maxWaterTempCelsius: 12,
      rating: 4,
    },
    ssi: { site: 9008, animals: [9105], weightKg: 10 },
  },
  {
    dive: {
      date: "2019-06-22",
      entryTime: "11:45",
      siteName: "Monastery Beach",
      purpose: "training",
      place: "Monterey",
      country: "United States",
      latitude: 36.5247,
      longitude: -121.927,
      maxDepthMeters: 16.2,
      durationSeconds: 2520,
      minWaterTempCelsius: 11,
      maxWaterTempCelsius: 12,
      rating: 3,
    },
    ssi: { site: 9009 },
  },
  {
    dive: {
      date: "2021-12",
      siteName:
        "The long swim-through past the second sand chute at the southern end of Santa Rosa Wall",
      place: "Cozumel",
      country: "Mexico",
      latitude: 20.3528,
      longitude: -87.0268,
      maxDepthMeters: 24,
      durationSeconds: 3120,
      notes: "Drift. Nobody could agree what this one is called.",
    },
  },
  { dive: { date: "2022-04-30", siteName: "Îlot aux Bénitiers 🐠", minWaterTempCelsius: 27 } },

  // The watch and SSI both have these. They should end up as one dive each.
  {
    dive: {
      date: "2026-03-12",
      entryTime: "10:05",
      utcOffsetMinutes: -240,
      siteName: "Hilma Hooker",
      place: "Bonaire",
      country: "Caribbean Netherlands",
      latitude: 12.1044,
      longitude: -68.2889,
      maxDepthMeters: 30.1,
      durationSeconds: 2657,
      minWaterTempCelsius: 26.9,
      maxWaterTempCelsius: 27.6,
      rating: 4,
      notes: "Down the buoy line, once round the wreck.",
      diveNumber: 21,
      avgDepthMeters: 17.3,
      airTempCelsius: 29,
      visibilityMeters: 25,
      current: "light",
      waterType: "salt",
      entryType: "shore",
      tanks: [
        { volumeLiters: 11.1, material: "aluminium", oxygenPercent: 32, startBar: 208, endBar: 74 },
      ],
      weightKilograms: 6,
      suit: "3 mm, long",
      buddies: ["Made-up Buddy", "Another One"],
      diveCenter: "Made Up Divers",
      wildlife: [{ name: "Green turtle" }, { name: "Great barracuda" }, { name: "Seahorse" }],
    },
    watch: {
      file: "bonaire-1-tank-and-route",
      tank: { start: 208, end: 74 },
      route: { east: -140, north: 90 },
      everySecond: true,
      climb: 10,
      feeling: 4,
    },
    ssi: { site: 9010, minutesLate: 2, animals: [9101], weightKg: 6 },
  },
  {
    dive: {
      date: "2026-03-12",
      entryTime: "11:58",
      utcOffsetMinutes: -240,
      siteName: "Salt Pier",
      place: "Bonaire",
      country: "Caribbean Netherlands",
      latitude: 12.0834,
      longitude: -68.2816,
      maxDepthMeters: 17.8,
      durationSeconds: 3797,
      minWaterTempCelsius: 26.8,
      maxWaterTempCelsius: 27.9,
      rating: 5,
      notes: "Squid under the pier on the way back.",
    },
    watch: {
      file: "bonaire-2-hour-later",
      tank: { start: 201, end: 58 },
      route: { east: 120, north: 160 },
    },
    ssi: { site: 9011, minutesLate: -5, animals: [9101, 9104, 9106] },
  },
  {
    dive: {
      date: "2026-08-02",
      entryTime: "14:20",
      utcOffsetMinutes: 0,
      siteName: "Silfra",
      waterType: "fresh",
      country: "Iceland",
      latitude: 64.2559,
      longitude: -21.1161,
      maxDepthMeters: 16.8,
      durationSeconds: 2177,
      minWaterTempCelsius: 2.4,
      maxWaterTempCelsius: 2.9,
      rating: 5,
      notes: "Could see the whole way to the far end.",
    },
    watch: { file: "silfra-no-tank-no-route" },
    ssi: { site: 9012, minutesLate: 0, weightKg: 14 },
  },

  // From the watch only. Evening in Hawaii is already tomorrow in UTC.
  {
    dive: {
      date: "2026-10-09",
      entryTime: "18:41",
      utcOffsetMinutes: -600,
      siteName: "Garden Eel Cove",
      place: "Kona",
      country: "United States",
      latitude: 19.7357,
      longitude: -156.0545,
      maxDepthMeters: 11.6,
      durationSeconds: 2897,
      minWaterTempCelsius: 25.8,
      maxWaterTempCelsius: 26.2,
      rating: 5,
    },
    watch: {
      file: "kona-night-tomorrow-in-utc",
      tank: { start: 212, end: 91 },
      route: { east: 25, north: 20 },
    },
  },
  {
    dive: {
      date: "2026-11-21",
      entryTime: "07:52",
      utcOffsetMinutes: 600,
      siteName: "SS Yongala",
      place: "Queensland",
      country: "Australia",
      latitude: -19.3044,
      longitude: 147.6219,
      maxDepthMeters: 28.4,
      durationSeconds: 2417,
      minWaterTempCelsius: 25.1,
      maxWaterTempCelsius: 26,
      rating: 5,
    },
    watch: { file: "yongala-south-of-the-equator", route: { east: 70, north: 110 } },
  },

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
