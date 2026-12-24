import type { DiveFields } from "./dive";
import { isNumber, type Loose, object, plausible } from "./loose";
import type { Found, ReadResult } from "./source";

/** SSI's numbers for what a tank is made of. The other conditions' numbers aren't known yet. */
const MATERIALS: Record<string, string> = { 19: "steel", 20: "aluminium" };

const DAMAGED = "This SSI export is damaged. Run the export script again.";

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

  const repeats = new Map<string, number>();
  const found = log.logbook_details.flatMap((entry) => {
    const dive = object(entry);
    if (!dive) return [];
    const { source, ...rest } = readDive(dive, sites, animals);
    // Old dives may have too little to tell them apart. They still are different entries in SSI.
    const repeat = (repeats.get(source.key) ?? 0) + 1;
    repeats.set(source.key, repeat);
    const key = repeat > 1 ? `${source.key} again ${repeat}` : source.key;
    return { ...rest, source: { ...source, key } };
  });
  return found.length > 0 ? { found } : { problem: "There are no dives in this SSI export." };
}

function readDive(dive: Loose, sites: Map<string, Loose>, animals: Map<string, Loose>): Found {
  const get = (name: string) => dive[`odin_user_log_${name}`];
  const site = sites.get(String(get("dive_sites_id")));
  const animalIds = get("animal_ids");
  const seen = (Array.isArray(animalIds) ? animalIds : []).map((id) => ({
    id,
    animal: animals.get(String(id)),
  }));

  const date = text(get("date"))?.slice(0, 10);
  const entryTime = text(get("entry_time"))?.slice(0, 5);
  const minutes = told(get("divetime"));
  const tank = Object.fromEntries(
    Object.entries({
      volumeLiters: told(get("tank_vol_l")),
      material: MATERIALS[String(get("var_tanktype_id"))],
      // Without this tick a dive may have been on air, or nobody may have said.
      oxygenPercent: get("ean") ? told(get("ean_percent")) : undefined,
      startBar: told(get("pressure_start_bar")),
      endBar: told(get("pressure_end_bar")),
    }).filter(([, value]) => value !== undefined),
  );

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
    tanks: Object.keys(tank).length > 0 ? [tank] : undefined,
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
      // SSI isn't known to give an id. The number is only used without a time, as renumbering changes it.
      key: `${date ?? "?"} ${entryTime ?? `number ${get("nr") ?? "?"}`}`,
      fields: plausible(fields),
    },
    series: {},
    // Everything in the export about this dive, including what isn't read yet.
    original: JSON.stringify({ dive, site, animals: seen.flatMap(({ animal }) => animal ?? []) }),
  };
}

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
  return new Map(entries.map((entry) => [String(entry[id]), entry]));
}
