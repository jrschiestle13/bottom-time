import type { DiveFields } from "./dive";
import { isNumber, type Loose, object, plausible, plausibleTank } from "./loose";
import type { Found, ReadResult } from "./source";

/** SSI's numbers for what a tank is made of. The other conditions' numbers aren't known yet. */
const MATERIALS: Record<string, string> = { 19: "steel", 20: "aluminium" };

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

  const others = notUnderstood(responses, log);

  const repeats = new Map<string, number>();
  const found: Found[] = [];
  let characters = 0;
  for (const entry of log.logbook_details) {
    const dive = object(entry);
    if (!dive) continue;
    const { source, ...rest } = readDive(dive, sites, animals);
    characters += rest.original.length;
    if (characters > MAX_CHARACTERS) return { problem: TOO_LARGE };
    // Old dives may have too little to tell them apart. They still are different entries in SSI.
    const repeat = (repeats.get(source.key) ?? 0) + 1;
    repeats.set(source.key, repeat);
    const key = repeat > 1 ? `${source.key} again ${repeat}` : source.key;
    found.push({ ...rest, source: { ...source, key }, ...(others && { others }) });
  }
  return found.length > 0 ? { found } : { problem: "There are no dives in this SSI export." };
}

/** The answers without what is read above. SSI may explain more of its numbers in the rest. */
function notUnderstood(responses: Loose = {}, log: Loose): string | undefined {
  const rest = without(responses, {
    get_divelog: without(log, {
      logbook_details: oddOnes(log.logbook_details),
      logbook_sites: oddOnes(log.logbook_sites),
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

function readDive(dive: Loose, sites: Map<string, Loose>, animals: Map<string, Loose>): Found {
  const get = (name: string) => dive[`odin_user_log_${name}`];
  const site = sites.get(idOf(get("dive_sites_id")));
  const animalIds = get("animal_ids");
  const seen = (Array.isArray(animalIds) ? animalIds : [])
    .map(idOf)
    .filter(Boolean)
    .map((id) => ({ id, animal: animals.get(id) }));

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

  const about = ["dive_sites_id", "depth_m", "divetime"]
    .map((name) => idOf(get(name)) || "?")
    .join(" ");

  const fields: { [Key in keyof DiveFields]: unknown } = {
    date,
    entryTime,
    diveNumber: told(get("nr")),
    siteName: text(site?.odin_dive_sites_name),
    durationSeconds: minutes && minutes * 60,
    maxDepthMeters: told(get("depth_m")),
    avgDepthMeters: told(get("avg_depth_m")),
    minWaterTempCelsius: told(get("watertemp_c")),
    maxWaterTempCelsius: told(get("watertemp_max_c")),
    weightKilograms: told(get("weight_kg")),
    tanks,
    diveCenter: text(get("divecenter_confirmed_name")),
    wildlife:
      seen.length > 0
        ? seen.map(({ id, animal }) => ({ name: animalName(animal) ?? `SSI animal ${id}` }))
        : undefined,
    notes: text(get("comment")),
  };

  return {
    source: {
      kind: "ssi",
      // SSI isn't known to give an id. Never the dive's number, which can move to another dive when an
      // older one is added.
      key: `${date ?? "?"} ${entryTime ?? about}`,
      fields: plausible(fields),
    },
    series: {},
    // Everything in the export about this dive, including what isn't read yet.
    original: JSON.stringify({
      dive,
      site,
      animals: seen.flatMap(({ animal }) => animal ?? []),
    }),
  };
}

const idOf = (value: unknown) =>
  typeof value === "string" || typeof value === "number" ? String(value) : "";

const text = (value: unknown) => (typeof value === "string" && value.trim()) || undefined;

/**
 * A number SSI was given. How it writes one that it wasn't is not known. Zero could well be how, so zero
 * counts as not given: losing a true 0 °C or 0 kg is better than making them up for every dive.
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
