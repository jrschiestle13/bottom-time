import { formatDate } from "../core/dates";
import type { Dive, DiveFields } from "../core/dive";
import type { Combined, Source, SourceKind } from "../core/source";
import { format, type Measure, type UnitSystem } from "../core/units";

export type Rows = [label: string, value: string][];

/** Leaves out whatever isn't recorded. */
export const known = (rows: [string, string | false | undefined][]) =>
  rows.filter((row): row is [string, string] => Boolean(row[1]));

const capital = (text: string | undefined) => text && text.charAt(0).toUpperCase() + text.slice(1);

const showIn = (units: UnitSystem) => (value: number | undefined, measure: Measure) =>
  value !== undefined && format(value, measure, units);

/** Such as "Training: Rescue Diver". Says nothing for a dive that nobody said it of. */
export const purposeOf = ({ purpose, course }: DiveFields) =>
  purpose === "training" && course ? `Training: ${course}` : capital(purpose);

/** What a dive has beyond its headline numbers, sorted under headings. */
export function sectionsOf(
  dive: DiveFields,
  units: UnitSystem,
  numberTanks = (dive.tanks?.length ?? 0) > 1,
): [title: string, rows: Rows][] {
  const { minWaterTempCelsius: cold, maxWaterTempCelsius: warm, tanks = [] } = dive;
  const show = showIn(units);

  const all: [string, Rows][] = [
    [
      "Conditions",
      known([
        // The coldest is already among the big numbers.
        ["Warmest water", warm !== cold && show(warm, "temperature")],
        ["Air", show(dive.airTempCelsius, "temperature")],
        ["Visibility", show(dive.visibilityMeters, "distance")],
        ["Current", capital(dive.current)],
        ["Water", capital(dive.waterType)],
        ["Entry", capital(dive.entryType)],
        ["Average depth", show(dive.avgDepthMeters, "depth")],
        [
          "Position",
          (dive.latitude !== undefined || dive.longitude !== undefined) &&
            `${dive.latitude ?? "–"}, ${dive.longitude ?? "–"}`,
        ],
        ["Rating", dive.rating !== undefined && `${dive.rating} of 5`],
      ]),
    ],
    [
      "Gear",
      known([
        ...tanks.flatMap((tank, index): [string, string | false | undefined][] => {
          const which = numberTanks ? ` ${index + 1}` : "";
          return [
            [`Gas${which}`, tank.oxygenPercent !== undefined && gasName(tank.oxygenPercent)],
            [
              `Tank${which}`,
              [show(tank.volumeLiters, "volume"), tank.material].filter(Boolean).join(", "),
            ],
            [`Pressure${which}`, pressures(tank, show)],
          ];
        }),
        ["Weight", show(dive.weightKilograms, "weight")],
        ["Suit", dive.suit],
      ]),
    ],
    [
      "People",
      known([
        ["Buddies", dive.buddies?.join(", ")],
        ["Guide", dive.guide],
        ["Dive centre", dive.diveCenter],
      ]),
    ],
  ];
  return all.filter(([, rows]) => rows.length > 0);
}

/** Only more oxygen than air has is called enriched. */
function gasName(oxygen: number) {
  if (Math.round(oxygen) === 21) return "Air";
  return oxygen > 21 && oxygen < 100 ? `EAN${oxygen}` : `${oxygen}% oxygen`;
}

function pressures(
  { startBar, endBar }: NonNullable<DiveFields["tanks"]>[number],
  show: (value: number | undefined, measure: "pressure") => string | false,
) {
  const [start, end] = [show(startBar, "pressure"), show(endBar, "pressure")];
  if (start && end) return `${start} to ${end}`;
  return (start && `${start} at the start`) || (end && `${end} at the end`);
}

/** A link to an album can be very long. The start says where it is, and the end tells one from another. */
const shortened = (link: string) => {
  const rest = link.replace(/^https?:\/\//, "");
  return rest.length > 48 ? `${rest.slice(0, 30)}…${rest.slice(-12)}` : rest;
};

/** Everything a dive has, as one list. */
export function allFacts(dive: DiveFields, units: UnitSystem, numberTanks: boolean): Rows {
  const show = showIn(units);
  return [
    ...known([
      ["Site", dive.siteName],
      ["Place", [dive.place, dive.country].filter(Boolean).join(", ")],
      ["Date", dive.date && formatDate(dive.date)],
      ["Time", dive.entryTime],
      ["Dive number", dive.diveNumber?.toString()],
      ["Training or fun", purposeOf(dive)],
      ["Deepest", show(dive.maxDepthMeters, "depth")],
      ["Dive time", show(dive.durationSeconds, "duration")],
      ["Coldest", show(dive.minWaterTempCelsius, "temperature")],
      ["Seen", dive.wildlife?.map(({ name }) => name).join(", ")],
      ["Notes", dive.notes],
      ["Photo album", dive.albumLink && shortened(dive.albumLink)],
    ]),
    ...sectionsOf(dive, units, numberTanks).flatMap(([, rows]) => rows),
  ];
}

const KINDS: Record<SourceKind, string> = { suunto: "Suunto app", ssi: "SSI" };

/** Where a dive or a part of one was logged. A combined one has several. */
export function originsOf(
  { fields: { combined = [] }, sources: ids }: Pick<Combined, "fields" | "sources">,
  sources: Source[],
): string[] {
  const own = ids.filter((id) => !combined.some((part) => part.sources.includes(id)));
  const kinds = own.map((id) => {
    const source = sources.find((one) => one.id === id);
    // Restoring a backup leaves out an import that is already with another dive.
    return source ? KINDS[source.kind] : "Import now with another dive";
  });
  const parts = combined.flatMap((part) => originsOf(part, sources));
  return [...new Set([...(own.length > 0 ? kinds : ["Added by hand"]), ...parts])];
}

/** Such as "Karpata, 1 May 2026, 10:00". */
export const titleOf = ({ siteName = "Site not recorded", date, entryTime }: Dive) =>
  [siteName, date && formatDate(date), entryTime].filter(Boolean).join(", ");
