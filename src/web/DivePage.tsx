import type { ReactNode } from "react";
import { Link } from "wouter";
import { formatDate } from "../core/dates";
import type { Dive } from "../core/dive";
import { format } from "../core/units";
import "./DivePage.css";
import { useLog } from "./log";
import { NotFound } from "./NotFound";
import { useUnits } from "./units";
import { WaterColumn } from "./WaterColumn";

export function DivePage({ id }: { id: string }) {
  const { dives, problem } = useLog();
  const dive = dives?.find((other) => other.id === id);
  if (dive) return <Details dive={dive} />;
  if (dives) return <NotFound />;
  return problem ? null : <h1 className="heading">Dive</h1>;
}

/** Words this long don't fit across a phone at full size. */
const LONG_WORD = 9;
const LONG_NAME = 12;

const titleClass = (name: string) => {
  if (name.length > LONG_NAME) return "title-long";
  return name.split(/\s+/).some((word) => word.length > LONG_WORD) ? "title-long-word" : "";
};

/** Tallest the water is drawn, and how tall a metre is until then. */
const TALLEST = 420;
const METER = 12;

function Details({ dive }: { dive: Dive }) {
  const [units] = useUnits();
  const { maxDepthMeters, durationSeconds, minWaterTempCelsius, notes, wildlife } = dive;
  const { startBar, endBar } = dive.tanks?.[0] ?? {};
  const name = dive.siteName ?? "Site not recorded";

  const stats = known([
    ["Deepest", maxDepthMeters !== undefined && format(maxDepthMeters, "depth", units)],
    ["Dive time", durationSeconds !== undefined && format(durationSeconds, "duration", units)],
    [
      "Coldest",
      minWaterTempCelsius !== undefined && format(minWaterTempCelsius, "temperature", units),
    ],
    [
      "Gas used",
      startBar !== undefined &&
        endBar !== undefined &&
        startBar >= endBar &&
        format(startBar - endBar, "pressure", units),
    ],
  ]);
  const sections = sectionsOf(dive, units);
  const nothing = stats.length === 0 && !notes && !wildlife && sections.length === 0;

  return (
    <>
      <title>{`${name} · Bottom Time`}</title>
      <h1 className={`title ${titleClass(name)}`}>{name}</h1>
      <div className="dive-line">
        {dive.diveNumber !== undefined && <span>Dive {dive.diveNumber}</span>}
        {(dive.place || dive.country) && (
          <span>{[dive.place, dive.country].filter(Boolean).join(", ")}</span>
        )}
        <span>
          {dive.date ? formatDate(dive.date, "long") : "No date"}
          {dive.entryTime && `, ${dive.entryTime}`}
        </span>
        <Link href={`/dives/${dive.id}/edit`} className="button">
          Edit
        </Link>
      </div>

      {nothing && (
        <p className="dive-nothing">Nothing else recorded. Edit it if more comes back to you.</p>
      )}

      <div className="dive-main">
        {maxDepthMeters !== undefined && (
          <div className="dive-water" aria-hidden="true">
            <WaterColumn
              depth={maxDepthMeters}
              pixelsPerMeter={Math.min(METER, TALLEST / maxDepthMeters)}
            />
          </div>
        )}
        <div className="dive-facts">
          {stats.length > 0 && <Table rows={stats} className="stats" />}
          {notes && <p className="dive-notes">{notes}</p>}
        </div>
      </div>

      <div className="dive-sections">
        {wildlife && (
          <Section title="Seen">
            <ul className="plain-list">
              {wildlife.map(({ name: animal }, index) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: names can repeat, and nothing moves
                <li key={index}>{animal}</li>
              ))}
            </ul>
          </Section>
        )}
        {sections.map(([title, rows]) => (
          <Section key={title} title={title}>
            <Table rows={rows} className="facts" />
          </Section>
        ))}
      </div>
    </>
  );
}

type Rows = [label: string, value: string][];

/** Leaves out whatever isn't recorded. */
const known = (rows: [string, string | false | undefined][]) =>
  rows.filter((row): row is [string, string] => Boolean(row[1]));

const capital = (text: string | undefined) => text && text.charAt(0).toUpperCase() + text.slice(1);

function sectionsOf(dive: Dive, units: "metric" | "imperial"): [title: string, rows: Rows][] {
  const { minWaterTempCelsius: cold, maxWaterTempCelsius: warm, tanks = [] } = dive;
  const show = (value: number | undefined, measure: Parameters<typeof format>[1]) =>
    value !== undefined && format(value, measure, units);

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
          dive.latitude !== undefined &&
            dive.longitude !== undefined &&
            `${dive.latitude}, ${dive.longitude}`,
        ],
        ["Rating", dive.rating !== undefined && `${dive.rating} of 5`],
      ]),
    ],
    [
      "Gear",
      known([
        ...tanks.flatMap((tank, index): [string, string | false | undefined][] => {
          const which = tanks.length > 1 ? ` ${index + 1}` : "";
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

const gasName = (oxygen: number) =>
  Math.round(oxygen) === 21 ? "Air" : oxygen === 100 ? "Oxygen" : `EAN${oxygen}`;

function pressures(
  { startBar, endBar }: { startBar?: number | undefined; endBar?: number | undefined },
  show: (value: number | undefined, measure: "pressure") => string | false,
) {
  const [start, end] = [show(startBar, "pressure"), show(endBar, "pressure")];
  if (start && end) return `${start} to ${end}`;
  return (start && `${start} at the start`) || (end && `${end} at the end`);
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

function Table({ rows, className }: { rows: Rows; className: string }) {
  return (
    <dl className={className}>
      {rows.map(([label, value]) => (
        <div key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
