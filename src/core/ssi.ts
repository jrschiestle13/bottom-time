import type { DiveFields } from "./dive";
import { isNumber, type Loose, object, plausible, plausibleTank } from "./loose";
import { roundDegrees } from "./places";
import { countedKey } from "./reimport";
import type { Found, ReadResult } from "./source";

// SSI's numbers for what is chosen from a list. How they are known: docs/research.md.
const MATERIALS: Record<string, string> = { 19: "steel", 20: "aluminium" };
const WATER_TYPES: Record<string, string> = { 4: "fresh", 5: "salt" };
const ENTRIES: Record<string, string> = { 21: "shore", 22: "boat" };
const CURRENTS: Record<string, string> = { 6: "none", 7: "light", 8: "strong" };

/** The only one seen so far. What SSI calls training is not known yet. */
const PURPOSES: Record<string, string> = { 24: "fun" };

const DAMAGED = "This SSI export is damaged. Run the export script again.";

const TOO_LARGE = "This SSI export is too large to read.";

/** Far more than any logbook, but not so much that a browser runs out of memory. */
const MAX_CHARACTERS = 100_000_000;

/** Whether a file is one our export script saved. What it holds: docs/research.md. */
export const isSsiExport = (file: unknown) => object(file)?.format === "bottom-time-ssi-export";

/** Reads every dive in the file that `tools/ssi-export.ts` saves. */
export function readSsi(file: unknown): ReadResult {
  const responses = object(object(file)?.responses);
  const log = object(responses?.get_divelog);
  if (!Array.isArray(log?.logbook_details)) return { problem: DAMAGED };

  const sites = byId(log.logbook_sites, "odin_dive_sites_id");
  const vars = object(object(responses?.get_wildlife_vars)?.wildlife);
  const animals = byId(vars?.animal, "id");
  const buddies = byId(log.logbook_buddies, "id");

  const others = notUnderstood(responses, log);

  // Old dives may have too little to tell them apart. They still are different entries in SSI.
  const counter = () => {
    const repeats = new Map<string, number>();
    return (key: string) => {
      const repeat = (repeats.get(key) ?? 0) + 1;
      repeats.set(key, repeat);
      return countedKey(key, repeat);
    };
  };
  const numbered = counter();
  // Every dive counted for these.
  const numberedFormer = counter();
  const found: Found[] = [];
  let characters = 0;
  for (const entry of log.logbook_details) {
    const dive = object(entry);
    if (!dive) continue;
    const { source, formerKey = "", ...rest } = readDive(dive, { sites, animals, buddies });
    characters += rest.original.length;
    if (characters > MAX_CHARACTERS) return { problem: TOO_LARGE };
    const former = numberedFormer(formerKey);
    const key = numbered(source.key);
    found.push({
      ...rest,
      source: { ...source, key },
      ...(key !== former && { formerKey: former }),
      ...(others && { others }),
    });
  }
  return found.length > 0 ? { found } : { problem: "There are no dives in this SSI export." };
}

/** The answers without what is read above. SSI may explain more of its numbers in the rest. */
function notUnderstood(responses: Loose = {}, log: Loose): string | undefined {
  const rest = without(responses, {
    get_divelog: without(log, {
      logbook_details: oddOnes(log.logbook_details),
      logbook_sites: oddOnes(log.logbook_sites),
      // Never kept whole: it is an address book.
      logbook_buddies: undefined,
    }),
    get_wildlife_vars: inside(responses.get_wildlife_vars, (vars) =>
      without(vars, {
        wildlife: inside(vars.wildlife, (groups) =>
          without(groups, { animal: oddOnes(groups.animal) }),
        ),
      }),
    ),
  });
  return rest && JSON.stringify(rest);
}

/** The same with those parts replaced, or taken out if undefined. Undefined if nothing is left. */
function without(whole: Loose, parts: Loose): Loose | undefined {
  const left = Object.entries({ ...whole, ...parts }).filter(([, value]) => value != null);
  return left.length > 0 ? Object.fromEntries(left) : undefined;
}

/** Something that should be an object. If it isn't, it wasn't read, so all of it stays. */
const inside = (value: unknown, change: (value: Loose) => unknown) => {
  const found = object(value);
  return found ? change(found) : value;
};

/** What wasn't read of a list: its entries of another kind, or all of it if it isn't a list. */
function oddOnes(list: unknown): unknown {
  if (!Array.isArray(list)) return list;
  const odd = list.filter((entry) => !object(entry));
  return odd.length > 0 ? odd : undefined;
}

/** SSI's own number for where a dive was, from what an import of it kept. */
export function ssiSiteOf(original: string): string | undefined {
  const site = idOf(told(object(object(JSON.parse(original))?.dive)?.odin_user_log_dive_sites_id));
  return /^\d{1,12}$/.test(site) ? site : undefined;
}

type Lists = Record<"sites" | "animals" | "buddies", Map<string, Loose>>;

function readDive(dive: Loose, { sites, animals, buddies }: Lists): Found {
  const get = (name: string) => dive[`odin_user_log_${name}`];
  const site = sites.get(idOf(get("dive_sites_id")));
  const seen = idsIn(get("animal_ids")).map((id) => ({ id, animal: animals.get(id) }));
  const divedWith = idsIn(get("buddy_ids")).flatMap((id) => whoIs(buddies.get(id)));

  const date = text(get("date"))?.slice(0, 10);
  const time = text(get("entry_time"))?.slice(0, 5);
  const entryTime = time === "00:00" ? undefined : time;
  const minutes = told(get("divetime"));
  const ean = get("ean");
  const nitrox = ean === true || told(ean) !== undefined;
  const tanks = plausibleTank({
    volumeLiters: told(get("tank_vol_l")),
    material: MATERIALS[idOf(get("var_tanktype_id"))],
    // Without this tick a dive may have been on air, or nobody may have said.
    oxygenPercent: nitrox ? told(get("ean_percent")) : undefined,
    startBar: told(get("pressure_start_bar")),
    endBar: told(get("pressure_end_bar")),
  });

  const gear = text(get("gear_details"));
  const names = divedWith.flatMap(({ firstname, lastname }) => {
    const name = [text(firstname), text(lastname)].filter(Boolean).join(" ");
    return name || [];
  });

  const about = ["dive_sites_id", "depth_m", "divetime"]
    .map((name) => idOf(get(name)) || "?")
    .join(" ");
  // Never the dive's number, which can move to another dive when an older one is added.
  const formerKey = `${date ?? "?"} ${entryTime ?? about}`;

  const fields: { [Key in keyof DiveFields]: unknown } = {
    date,
    entryTime,
    diveNumber: told(get("nr")),
    purpose: PURPOSES[idOf(get("var_divetype_id"))],
    siteName: text(site?.odin_dive_sites_name),
    ...(site && readPlace(site)),
    durationSeconds: minutes && minutes * 60,
    maxDepthMeters: told(get("depth_m")),
    avgDepthMeters: told(get("avg_depth_m")),
    minWaterTempCelsius: told(get("watertemp_c")),
    maxWaterTempCelsius: told(get("watertemp_max_c")),
    airTempCelsius: told(get("airtemp_c")),
    visibilityMeters: told(get("vis_m")),
    current: CURRENTS[idOf(get("var_current_id"))],
    waterType: WATER_TYPES[idOf(get("var_watertype_id"))],
    entryType: ENTRIES[idOf(get("var_entry_id"))],
    weightKilograms: told(get("weight_kg")),
    suit: SUIT.test(gear ?? "") ? gear : undefined,
    tanks,
    buddies: names.length > 0 ? names : undefined,
    diveCenter: text(get("divecenter_confirmed_name")),
    wildlife:
      seen.length > 0
        ? seen.map(({ id, animal }) => ({ name: animalName(animal) ?? `SSI animal ${id}` }))
        : undefined,
    rating: told(get("rating")),
    notes: text(get("comment")),
  };

  return {
    source: {
      kind: "ssi",
      key: idOf(told(get("id"))) || formerKey,
      fields: plausible(fields),
    },
    formerKey,
    series: {},
    // Everything in the export about this dive, including what isn't read yet.
    original: JSON.stringify({
      dive,
      site,
      animals: seen.flatMap(({ animal }) => animal ?? []),
      buddies: divedWith,
    }),
  };
}

/** What the diver wrote about their gear is mostly the suit. Anything else has no field. */
const SUIT = /suit|short(y|ie)|\d ?mm/i;

/** SSI has the rest of a buddy's address book entry too. Their contact details have no place in a dive log. */
const whoIs = (buddy: Loose | undefined): Loose[] =>
  buddy ? [{ id: buddy.id, firstname: buddy.firstname, lastname: buddy.lastname }] : [];

/** Where a site is. The one who added it filled in either SSI's own regions, or what a map said. */
function readPlace(site: Loose) {
  const get = (name: string) => {
    const words = text(site[`odin_dive_sites_${name}`]);
    return words === "undefined" ? undefined : words;
  };
  // Half a position is none, so what isn't given is as impossible as what can't be.
  const latitude = told(site.odin_dive_sites_lat) ?? Number.NaN;
  const longitude = told(site.odin_dive_sites_lon) ?? Number.NaN;
  const isPlaced = Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
  return {
    place: get("areas_name") ?? get("regions_name") ?? get("meta_area") ?? get("meta_region"),
    country: countryOf(site.odin_countries_code_iso) ?? get("meta_country"),
    ...(isPlaced && { latitude: roundDegrees(latitude), longitude: roundDegrees(longitude) }),
  };
}

/** Named as in `data/dive-sites`, where a browser says it in another way. */
const COUNTRIES = new Map([
  ["CZ", "Czech Republic"],
  ["LC", "Saint Lucia"],
  ["MM", "Myanmar"],
  ["TR", "Turkey"],
  ["VC", "Saint Vincent and the Grenadines"],
]);

/** By the code, since SSI writes some names in capitals, and some in its own way. */
export function countryOf(code: unknown): string | undefined {
  // ZZ stands for an unknown one.
  if (typeof code !== "string" || !/^[A-Z]{2}$/.test(code) || code === "ZZ") return undefined;
  return (
    COUNTRIES.get(code) ??
    new Intl.DisplayNames("en", { type: "region", fallback: "none" }).of(code)
  );
}

const idsIn = (list: unknown) => (Array.isArray(list) ? list : []).map(idOf).filter(Boolean);

const idOf = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";

const text = (value: unknown) => (typeof value === "string" && value.trim()) || undefined;

/**
 * A number SSI was given. It writes some that it wasn't as nothing and others as zero, so zero counts as
 * not given: losing a true 0 °C or 0 kg is better than making them up for every dive.
 */
function told(value: unknown): number | undefined {
  const number = typeof value === "string" ? Number(value) : value;
  return isNumber(number) && number !== 0 ? number : undefined;
}

/** "green_turtle" becomes "Green turtle". */
function animalName(animal: Loose | undefined) {
  const words = text(animal?.title_key)?.replaceAll("_", " ").trim();
  return words && words.charAt(0).toUpperCase() + words.slice(1);
}

function byId(list: unknown, id: string): Map<string, Loose> {
  const entries: Loose[] = (Array.isArray(list) ? list : []).map((entry) => object(entry) ?? {});
  return new Map(entries.map((entry) => [idOf(entry[id]), entry]));
}
