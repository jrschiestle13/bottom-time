export type UnitSystem = "metric" | "imperial";

interface Unit {
  symbol: string;
  fromMetric: (value: number) => number;
  toMetric: (value: number) => number;
  /** Decimals to show when editing. The exact value is kept beside the text. */
  digits: number;
}

const scaled = (symbol: string, perMetric: number, digits: number): Unit => ({
  symbol,
  fromMetric: (value) => value * perMetric,
  toMetric: (value) => value / perMetric,
  digits,
});

const fixed = (symbol: string, digits: number) => {
  const unit = scaled(symbol, 1, digits);
  return { metric: unit, imperial: unit };
};

/** Everything measured, with how each system writes it. Storage is always the metric one. */
const UNITS = {
  depth: { metric: scaled("m", 1, 2), imperial: scaled("ft", 1 / 0.3048, 2) },
  distance: { metric: scaled("m", 1, 2), imperial: scaled("ft", 1 / 0.3048, 2) },
  temperature: {
    metric: scaled("°C", 1, 1),
    imperial: {
      symbol: "°F",
      fromMetric: (value) => value * 1.8 + 32,
      toMetric: (value) => (value - 32) / 1.8,
      digits: 1,
    },
  },
  pressure: { metric: scaled("bar", 1, 1), imperial: scaled("psi", 14.503774, 1) },
  weight: { metric: scaled("kg", 1, 2), imperial: scaled("lb", 1 / 0.45359237, 2) },
  // Stored in seconds.
  duration: { metric: scaled("min", 1 / 60, 1), imperial: scaled("min", 1 / 60, 1) },
  // American tanks are named by the gas they hold, which can't be turned into litres without knowing
  // their working pressure. So this one is litres everywhere.
  volume: fixed("L", 1),
  percent: fixed("%", 1),
  count: fixed("", 0),
  degrees: fixed("°", 6),
} satisfies Record<string, Record<UnitSystem, Unit>>;

export type Measure = keyof typeof UNITS;

export const unitFor = (measure: Measure, system: UnitSystem): Unit => UNITS[measure][system];

/** The number alone, for editing: as precise as anyone types it, without needless zeros: "18.3", "27". */
export function formatNumber(value: number, measure: Measure, system: UnitSystem): string {
  const { fromMetric, digits } = unitFor(measure, system);
  // Adding 0 turns -0 into 0.
  return String(Number(fromMetric(value).toFixed(digits)) + 0);
}

/** The same for reading rather than editing: fewer decimals, and depths line up, as in "18.0". */
export function formatValue(value: number, measure: Measure, system: UnitSystem): string {
  const { fromMetric } = unitFor(measure, system);
  if (measure === "depth") {
    // A sensor can read a little above the surface, and "-0.0" says nothing.
    return fromMetric(value)
      .toFixed(system === "metric" ? 1 : 0)
      .replace(/^-(?=[0.]+$)/, "");
  }
  if (WHOLE.includes(measure)) return String(Math.round(fromMetric(value)) + 0);
  return formatNumber(value, measure, system);
}

/** Read as whole numbers. More would be noise. */
const WHOLE: Measure[] = ["distance", "temperature", "pressure", "duration"];

/** With its unit: "18.0 m", "27 °C". */
export const format = (value: number, measure: Measure, system: UnitSystem): string =>
  `${formatValue(value, measure, system)} ${unitFor(measure, system).symbol}`.trim();

/** "3,000" is three thousand to some people and three to others, and either could be a real value. */
export const isAmbiguous = (typed: string) => /^\s*[-−]?\d{1,3}(,\d{3})+\s*$/.test(typed);

/** Reads what someone typed into metric. Empty is undefined; not a clear number is NaN. */
export function parseNumber(
  typed: string,
  measure: Measure,
  system: UnitSystem,
): number | undefined {
  const text = typed.trim().replace(",", ".").replace("−", "-");
  if (!text) return undefined;
  if (isAmbiguous(typed) || !/^-?(\d+\.?\d*|\.\d+)$/.test(text)) return Number.NaN;
  // Floating point leaves crumbs such as 18.288000000000004.
  return Number(unitFor(measure, system).toMetric(Number(text)).toFixed(6));
}

/** A long time, in hours and minutes: "21 h 14 min". */
export function formatDuration(seconds: number): string {
  const minutes = Math.round(seconds / 60);
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours} h ${minutes % 60} min` : `${minutes} min`;
}

/** How far apart two places are. Not in the table above, whose distances are along a dive and in metres or feet. */
export function formatFar(km: number, system: UnitSystem): string {
  const far = Math.round(system === "metric" ? km : km / 1.609344);
  return `${far < 1 ? "under 1" : far.toLocaleString("en")} ${system === "metric" ? "km" : "mi"}`;
}
