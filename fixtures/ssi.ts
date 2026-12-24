import type { MadeUpDive, Ssi } from "./logbook.ts";
import { DIVE_FIELDS } from "./ssi-fields.ts";
import { round } from "./suunto.ts";

type Dive = MadeUpDive["dive"];
type Row = Record<string, unknown>;

const ANIMALS = {
  9101: { title: "green_turtle", latin: "Chelonia mydas", block: "reptiles" },
  9102: { title: "manta_ray", latin: "Mobula birostris", block: "rays" },
  9103: { title: "napoleon_wrasse", latin: "Cheilinus undulatus", block: "fish" },
  9104: { title: "grey_reef_shark", latin: "Carcharhinus amblyrhynchos", block: "sharks" },
  9105: { title: "harbour_seal", latin: "Phoca vitulina", block: "mammals" },
  9106: { title: "caribbean_reef_squid", latin: "Sepioteuthis sepioidea", block: "molluscs" },
};

/** The invented diver. */
const DIVER = 9_000_001;
/** The only one they told SSI that they dived with, by the number in their address book. */
const BUDDY = 9_300_001;
const CHANGED = "2026-11-30 18:20:00";

const COUNTRIES: Record<string, [code: string, threeLetters: string]> = {
  Australia: ["AU", "AUS"],
  Austria: ["AT", "AUT"],
  "Caribbean Netherlands": ["BQ", "BES"],
  Cyprus: ["CY", "CYP"],
  Egypt: ["EG", "EGY"],
  Iceland: ["IS", "ISL"],
  Malta: ["MT", "MLT"],
  Palau: ["PW", "PLW"],
  Thailand: ["TH", "THA"],
  "United States": ["US", "USA"],
};

/** The file our own export script saves: SSI's answers, untouched, under the name of each question. */
export function ssiExport(logbook: MadeUpDive[]): string {
  const logged = logbook.flatMap(({ dive, ssi }) => (ssi ? [{ dive, ssi }] : []));
  const sites = new Map<number, typeof logged>();
  for (const one of logged) {
    const { site } = one.ssi;
    if (site) sites.set(site, [...(sites.get(site) ?? []), one]);
  }
  const responses = {
    get_divelog: {
      verified_dives: 1,
      homescreen_dives: logged.length,
      verified_freediving_sessions: 0,
      homescreen_sessions: 0,
      verified_snorkel_sessions: 0,
      homescreen_snorkel_sessions: 0,
      highest_certified_divelognumber_scuba: 1,
      highest_certified_divelognumber_freediving: 0,
      highest_certified_divelognumber_snorkel: 0,
      logbook_sites: [...sites].map(([id, visits], index) => siteRow(id, visits, index)),
      logbook_details: logged.map(({ dive, ssi }, index) => diveRow(dive, ssi, index)),
      logbook_buddies: [buddyRow()],
      logbook_stats: stats(logged),
      logbook_history: history(),
    },
    get_wildlife_vars: {
      wildlife: {
        group: [
          animalRow(9001, { title: "sharks", latin: "Selachii", block: "" }, "group", true),
          animalRow(9002, { title: "rays", latin: "Batoidea", block: "" }, "group", false),
        ],
        animal: Object.entries(ANIMALS).map(([id, animal]) =>
          animalRow(Number(id), animal, "salt", true),
        ),
      },
    },
  };
  const file = {
    format: "bottom-time-ssi-export",
    version: 1,
    exportedAt: "2026-12-01T12:00:00.000Z",
    responses,
  };
  return `${JSON.stringify(file, null, 1)}\n`;
}

const wholeOrNull = (value: number | undefined) => (value === undefined ? null : round(value));

/** The same measure twice, as SSI has it, in metric and imperial units. */
const inFeet = (meters: number | undefined) =>
  meters === undefined ? null : round(meters / 0.3048, 1);
const inFahrenheit = (celsius: number | undefined) =>
  celsius === undefined ? null : round(celsius * 1.8 + 32);
const inPounds = (kilograms: number | undefined) =>
  kilograms === undefined ? null : round(kilograms / 0.45359237, 1);
const inPsi = (bar: number | undefined) => (bar === undefined ? null : round(bar * 14.5038));

const WATER_TYPES = { fresh: 4, salt: 5, brackish: null };
const ENTRIES = { shore: 21, boat: 22 };
const CURRENTS = { none: 6, light: 7, strong: 8, moderate: null };

function diveRow(dive: Dive, ssi: Ssi, index: number): Row {
  // How SSI writes a partial date isn't known, and filling it in would be a guess.
  if (dive.date?.length !== 10) throw new Error(`SSI dive ${index + 1} needs a full date.`);
  const start =
    Date.parse(`${dive.date}T${dive.entryTime ?? "00:00"}:00Z`) + (ssi.minutesLate ?? 0) * 60_000;
  const [date = "", clock = ""] = new Date(start).toISOString().split("T");
  const time = clock.slice(0, 5);
  // SSI always has a type of water, and the sea is its first choice.
  const { waterType = "salt" } = dive;
  const isLake = waterType === "fresh";
  const { minWaterTempCelsius: cold, maxWaterTempCelsius: warm } = dive;
  // Dives logged by the newer app have a few more numbers.
  const isNew = index % 2 === 1;

  const about: Row = {
    id: 9_100_001 + index,
    user_master_id: DIVER,
    nr: index + 1,
    dive_type: 0,
    deleted: 0,
    date,
    entry_time: time,
    datetime: `${date} ${time}`,
    transferDate: date,
    last_sync: `${date} 21:15:00`,
    dive_sites_id: ssi.site ?? null,
    divetime: dive.durationSeconds === undefined ? null : round(dive.durationSeconds / 60),
    depth_m: dive.maxDepthMeters ?? null,
    depth_ft: inFeet(dive.maxDepthMeters),
    var_divetype_id: 24,
    var_water_body_id: isLake ? 16 : 13,
    var_watertype_id: WATER_TYPES[waterType],
    var_entry_id: dive.entryType ? ENTRIES[dive.entryType] : null,
    var_current_id: dive.current ? CURRENTS[dive.current] : null,
    var_surface_id: isNew ? 10 : null,
    var_specialdive_id: ["", "25,31", null, 40][index % 4],
    watertemp_c: wholeOrNull(cold),
    watertemp_f: inFahrenheit(cold),
    watertemp_max_c: wholeOrNull(warm),
    watertemp_max_f: inFahrenheit(warm),
    airtemp_c: wholeOrNull(dive.airTempCelsius),
    airtemp_f: inFahrenheit(dive.airTempCelsius),
    vis_m: dive.visibilityMeters ?? null,
    vis_ft: inFeet(dive.visibilityMeters),
    weight_kg: ssi.weightKg ?? null,
    weight_lb: inPounds(ssi.weightKg),
    rating: dive.rating ?? 0,
    comment: dive.notes ?? "",
    gear_details: dive.suit ?? "",
    var_tanktype_id: ssi.tank?.typeId ?? null,
    tank_vol_l: ssi.tank?.litres ?? null,
    ean: ssi.gas ? 1 : 0,
    ean_percent: ssi.gas?.oxygenPercent ?? 0,
    pressure_start_bar: ssi.tank?.start ?? null,
    pressure_start_psi: inPsi(ssi.tank?.start),
    pressure_end_bar: ssi.tank?.end ?? null,
    pressure_end_psi: inPsi(ssi.tank?.end),
    divecenter_confirmed_name: ssi.center ?? "",
    animal_ids: ssi.animals ?? [],
    buddy_ids: dive.buddies ? [BUDDY] : [],
    gear: [],
    verified: false,
    confirmed: false,
    data_deco_dive_id: 9_200_001 + index,
    data_deco_log_id: 9_100_001 + index,
    ...(isNew && {
      apple_watch_log_id: 9_100_001 + index,
      apple_watch_mid: DIVER,
      apple_watch_id: 0,
      apple_watch: 0,
      apple_watch_updated: CHANGED,
      housing: 0,
      housing_dive_local_id: 0,
      dive_on_own_risk: 0,
      gearconfiguration_log_id: 9_100_001 + index,
      gearconfiguration_mid: DIVER,
      gearconfiguration_id: 1,
      gearconfiguration_timestamp: CHANGED,
    }),
  };
  const others: Row = {
    app_version: isNew ? "MADE_9.9.1-up" : "MADE_9.9.0",
    timestamp: CHANGED,
    updates: 1,
    log_linked_log_id: 9_100_001 + index,
    log_linked_mid: DIVER,
    log_linked_timestamp: CHANGED,
    log_linked_brevet_rule_id: 0,
    log_linked_update_comment: isNew ? "" : null,
    log_linked_updated_by: isNew ? "MADE UP" : null,
    log_extended_data_log_id: isNew ? 9_100_001 + index : null,
    log_extended_data_mid: isNew ? DIVER : null,
    log_extended_data_hashedidentifier: isNew ? "made-up" : null,
    debug_get_dives_for_master_id_for_app_2022: 1,
  };

  const known = new Map(Object.entries(others));
  for (const [name, value] of Object.entries(about)) known.set(`odin_user_log_${name}`, value);
  for (const name of known.keys()) {
    if (!DIVE_FIELDS.includes(name)) throw new Error(`SSI has no field ${name}.`);
  }
  return Object.fromEntries(
    DIVE_FIELDS.map((name) => [name, known.has(name) ? known.get(name) : emptyFor(name)]),
  );
}

const ZERO = [
  "divecenter_confirmed divecenter_confirmed_id leader_confirmed_id user_confirmed_id",
  "buddy_confirmed_buddyid alarm_fast_ascent alarm_deco_stop alarm_deco_violation",
  "divecomputer_imported",
].flatMap((names) => names.split(" "));
const NO_TEXT = [
  "leader_nr units divecenter_confirmed_name leader_confirmed_name user_confirmed_name",
  "buddy_confirmed_name diveComputer diveComputerData depthDataset gf_set tempDataset gfnowDataset",
  "gfSurfDataset deepestDecoDataset tankPressureDataset alarmDataset freeDiveSessionCharts",
  "divecomputer_dive_ref divecomputer_ref divecomputer_serial_nr divecomputer_firmware",
  "divecomputer_ble_id divecomputer_name divecomputer_manufacturer",
].flatMap((names) => names.split(" "));

/** SSI has three ways to say nothing. Which one it uses depends on the field. */
function emptyFor(name: string): null | 0 | "" {
  const field = name.replace("odin_user_log_", "");
  if (ZERO.includes(field)) return 0;
  return NO_TEXT.includes(field) ? "" : null;
}

/** SSI's pin isn't quite where the watch says. */
const OFF = 0.03;

function siteRow(id: number, visits: { dive: Dive; ssi: Ssi }[], index: number): Row {
  const dives = visits.map(({ dive }) => dive);
  const [dive = {}] = dives;
  const { siteName = "", place = "", country = "" } = dive;
  const [latitude, longitude] = visits[0]?.ssi.at ?? [dive.latitude, dive.longitude];
  if (latitude === undefined || longitude === undefined) throw new Error(`Where is ${siteName}?`);
  const [north, east] = [round(latitude + OFF, 6), round(longitude + OFF, 6)];
  const [code, threeLetters] = COUNTRIES[country] ?? [];
  if (!code) throw new Error(`Which code does ${country || siteName} have?`);
  const changedBy = "Mid: 9000003 - MadeUp";
  const hasOwnRegions = index % 3 === 0;
  const hasOtherNames = index % 2 === 0;
  return {
    odin_dive_sites_id: id,
    odin_dive_sites_country_iso3: threeLetters,
    odin_dive_sites_region_id: hasOwnRegions ? 901 : 0,
    odin_dive_sites_area_id: hasOwnRegions ? 902 : 0,
    odin_dive_sites_name: siteName,
    odin_dive_sites_meta_country: country,
    odin_dive_sites_meta_region: index % 4 === 1 ? "" : place,
    odin_dive_sites_meta_area: index % 4 === 1 ? place : "",
    odin_dive_sites_meta_address: hasOtherNames ? `${country} ` : "",
    country_lalo: `${north.toFixed(6)},${east.toFixed(6)}`,
    odin_dive_sites_lat: north,
    odin_dive_sites_lon: east,
    odin_dive_sites_geo_locked: 1,
    odin_countries_code_iso: code,
    odin_countries: country.toUpperCase(),
    odin_dive_sites_regions_name: (hasOwnRegions && place) || null,
    odin_dive_sites_areas_name: ["", "undefined", "", place][index % 4],
    odin_dive_sites_address: hasOtherNames ? country : "",
    odin_dive_sites_is_private: 0,
    odin_dive_sites_deleted: 0,
    odin_dive_sites_geo_set_by: changedBy,
    odin_dive_sites_added_date: "2015-01-01 08:00:00",
    odin_dive_sites_comment: hasOtherNames ? "made up" : "",
    odin_dive_sites_on_water: hasOtherNames ? 1 : 0,
    odin_dive_sites_alias_ids: hasOtherNames ? "9901," : "",
    timestamp: CHANGED,
    current: {
      no_current: 1,
      light_current: 1,
      strong_current: 0,
      ripping_current: hasOtherNames ? null : 0,
    },
    myloggedDives: dives.length,
    myAverageMaxDepth: round(mean(dives.map(({ maxDepthMeters = 0 }) => maxDepthMeters))),
    myAverageRating: round(mean(dives.map(({ rating = 0 }) => rating))),
    myAverageDivetime: round(mean(dives.map(({ durationSeconds = 0 }) => durationSeconds / 60))),
    odin_user_log_animal_ids: hasOtherNames ? [9101] : [],
    bow: dive.waterType === "fresh" ? "lake" : "ocean",
    odin_dive_sites_pos_verified: changedBy,
    ...(hasOtherNames && {
      // Written for a web page.
      alias_names_search: `${siteName} &#039;North&#039;`.toLowerCase(),
      alias_names: [`${siteName} &#039;North&#039;`],
    }),
  };
}

/** SSI gives the whole address book, which the import must leave out but for the name. */
const buddyRow = (): Row => ({
  id: BUDDY,
  master_id: DIVER,
  buddy_master_id: 9_000_002,
  firstname: "Made-up",
  lastname: "Buddy",
  dob: "1990-01-01",
  favorite: 0,
  email: "made.up@example.com",
  phone: 5_550_100,
  address: "",
  comment: "",
  nickname: "Buddy",
  added: "2016-01-01 10:00:00",
  image: "https://example.com/buddy.jpg",
  deleted: 0,
  forename: "Made-up",
  city: "Nowhere",
  country: "NOW",
  mobile_c: "",
  phone_c: 5_550_100,
  leader_nr: "",
  leader_active: 0,
  image_timestamp: 1_500_000_000,
  confirmed: 1,
});

function animalRow(
  id: number,
  { title, latin, block }: { title: string; latin: string; block: string },
  water: string,
  hasImages: boolean,
): Row {
  const url = "https://example.com/animal.jpg";
  const copyright = "Nobody";
  const isGroup = water === "group";
  return {
    ...(hasImages && {
      images: {
        top: { url, copyright, image_time: 1_500_000_000 },
        thumb: { copyright, url },
      },
    }),
    id,
    level: 1,
    water,
    latin,
    title_key: title,
    title_key2: `wl_wildlifeheadline_${id}`,
    description_key: `wl_wildlifedescr1_${id}`,
    description_key_2: `wl_wildlifedescr2_${id}`,
    display: {
      env: isGroup ? "" : water,
      block,
      block_sort: isGroup ? "" : 1000,
      group: "",
      group_sort: "",
      option: title,
      option_sort: 12_000,
    },
    timestamp: CHANGED,
    keywords: title.replaceAll("_", " "),
  };
}

const mean = (values: number[]) =>
  values.reduce((sum, value) => sum + value, 0) / Math.max(values.length, 1);

/** What SSI adds up itself. The import doesn't read it, so most of it is only the right kind of value. */
function stats(logged: { dive: Dive; ssi: Ssi }[]): Row {
  const depths = logged.map(({ dive }) => dive.maxDepthMeters ?? 0);
  const minutes = logged.map(({ dive }) => round((dive.durationSeconds ?? 0) / 60));
  const total = (values: number[]) => round(values.reduce((sum, value) => sum + value, 0));
  const count = (is: (dive: Dive) => boolean) => logged.filter(({ dive }) => is(dive)).length;
  const month = { "3": 2 };
  const seen = { "9101": 2, "9104": 1 };
  return {
    myLoggedDives: logged.length,
    myAverageMaxDepth: round(mean(depths)),
    myAverageMaxDepthFt: 60,
    myMaxDepth: round(Math.max(...depths)),
    myMaxDepthFt: 100,
    totalDepth: total(depths),
    totalDepthFt: 900,
    myAverageDivetime: round(mean(minutes)),
    totalDiveTime: total(minutes),
    minDiveTime: Math.min(...minutes),
    maxDiveTime: Math.max(...minutes),
    myAverageRating: 4,
    myAverageVis: 17,
    myAverageWaterTemp: 22,
    myAverageWaterTempF: 72,
    minWaterTemp: 0,
    minWaterTempF: 32,
    maxWaterTemp: 30,
    maxWaterTempF: 86,
    myAverageAirTemp: 28,
    myAverageAirTempF: 82,
    minAirTemp: 28,
    minAirTempF: 82,
    maxAirTemp: 28,
    maxAirTempF: 82,
    myAverageWeight: 7,
    myAverageWeightLb: 15,
    minWeight: 5.5,
    minWeightLb: 12.1,
    maxWeight: 12.5,
    maxWeightLb: 27.6,
    myVisitedSites: new Set(logged.map(({ ssi }) => ssi.site)).size,
    myNitroxDives: logged.filter(({ ssi }) => ssi.gas).length,
    myAverageNitroxMix: null,
    myRatedDives: count(({ rating }) => rating !== undefined),
    myAverageAMV: null,
    minAMV: null,
    maxAMV: null,
    info: "Made up.",
    dives_per_year_month: { "2016": month, "2026": month },
    dives_per_activity: { scuba: logged.length },
    dives_per_var: {
      current: {
        no_current: count(({ current }) => current === "none"),
        light_current: count(({ current }) => current === "light"),
        strong_current: count(({ current }) => current === "strong"),
      },
      entry: {
        shore: count(({ entryType }) => entryType === "shore"),
        boat: count(({ entryType }) => entryType === "boat"),
      },
      divetype: { fun: logged.length },
      specialdive: { boat: 3, deep: 3, drift: 0, wreck: 3 },
      surface: { calm: 6, waves: 0, choppy: 0 },
      water_body: { ocean: 11, lake: 2, river: 0, quarry: 0 },
      watertype: { fresh: 2, salt: 11, brackish: 0 },
    },
    sightings: seen,
    sightings_per_year_month: { "2016": { "3": seen }, "2026": { "3": seen } },
    center_stamped_dives: [],
    myAverageSac: 0,
  };
}

const HISTORY_NUMBERS = [
  "scuba_totaldives scuba_since scuba_totaldivetime scuba_maxdivetime scuba_mindivetime",
  "scuba_totaldepth scuba_totaldepth_ft scuba_maxdepth scuba_maxdepth_ft scuba_totaldivesites",
  "scuba_totaldivesnitrox scuba_totaldivestrimix scuba_totaldivesdeco scuba_totaldecotime scuba_maxdecotime",
].flatMap((names) => names.split(" "));
const HISTORY_EMPTY = [
  "maxwatertemp maxwatertemp_f minwatertemp minwatertemp_f maxairtemp maxairtemp_f minairtemp minairtemp_f",
  "maxsac maxsac_cft minsac minsac_cft minweight minweight_lb maxweight maxweight_lb",
].flatMap((names) => names.split(" ").map((name) => `scuba_${name}`));
const FREEDIVING = [
  "sessions since totaldivesites sta_maxdivetime",
  ..."dyn_maxdistance dnf_maxdistance fim_maxdepth cwt_maxdepth cnf_maxdepth vwt_maxdepth"
    .split(" ")
    .map((name) => `${name} ${name}_ft`),
].flatMap((names) => names.split(" ").map((name) => `freediving_${name}`));

/** Dives from before the app, which SSI has only as totals. */
function history(): Row {
  const rebreather = (name: string) => [
    [`${name}_runtime`, 0],
    [`${name}_units`, []],
    [`${name}_maxdecotime`, 0],
  ];
  const all = [
    ["mid", DIVER],
    ["confirmed", 1],
    ...HISTORY_NUMBERS.map((name) => [name, name === "scuba_totaldives" ? 5 : 0]),
    ...HISTORY_EMPTY.map((name) => [name, null]),
    ...FREEDIVING.map((name) => [name, 0]),
    ...rebreather("scr"),
    ...rebreather("ccr"),
    ["ohe_totaldivetime", 0],
    ["ohe_maxdecotime", 0],
    ["confirmedby", "Made Up"],
    ["confirmeddate", "2016-01-01"],
    ["confirmedcomment", "made up"],
    ["created", "2016-01-01 10:00:00"],
    ["updated", CHANGED],
  ];
  return Object.fromEntries(all.map(([name, value]) => [`history_${name}`, value]));
}
