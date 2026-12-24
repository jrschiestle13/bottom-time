import type { MadeUpDive, Ssi } from "./logbook.ts";
import { type Expected, runFile, suuntoFile } from "./suunto.ts";

const round = (value: number, digits = 0) => Number(value.toFixed(digits));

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
