export type UnitSystem = "metric" | "imperial";

interface Unit {
  symbol: string;
  fromMetric: (value: number) => number;
  toMetric: (value: number) => number;
  /** Decimals worth showing. */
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
  depth: { metric: scaled("m", 1, 1), imperial: scaled("ft", 1 / 0.3048, 0) },
  distance: { metric: scaled("m", 1, 0), imperial: scaled("ft", 1 / 0.3048, 0) },
  temperature: {
    metric: scaled("°C", 1, 0),
    imperial: {
      symbol: "°F",
      fromMetric: (value) => value * 1.8 + 32,
      toMetric: (value) => (value - 32) / 1.8,
      digits: 0,
    },
  },
  pressure: { metric: scaled("bar", 1, 0), imperial: scaled("psi", 14.503774, 0) },
  weight: { metric: scaled("kg", 1, 1), imperial: scaled("lb", 1 / 0.45359237, 0) },
  // Stored in seconds.
  duration: { metric: scaled("min", 1 / 60, 0), imperial: scaled("min", 1 / 60, 0) },
  // American tanks are named by the gas they hold, which can't be turned into litres without knowing
  // their working pressure. So this one is litres everywhere.
  volume: fixed("L", 1),
  percent: fixed("%", 1),
  count: fixed("", 0),
  degrees: fixed("°", 5),
} satisfies Record<string, Record<UnitSystem, Unit>>;

export type Measure = keyof typeof UNITS;

export const unitFor = (measure: Measure, system: UnitSystem): Unit => UNITS[measure][system];

/** The number alone, rounded for reading, without needless zeros: "18.3", "27". */
export function formatNumber(value: number, measure: Measure, system: UnitSystem): string {
  const { fromMetric, digits } = unitFor(measure, system);
  // Adding 0 turns -0 into 0.
  return String(Number(fromMetric(value).toFixed(digits)) + 0);
}

/** The number with its unit: "18.3 m", "27 °C". */
export function format(value: number, measure: Measure, system: UnitSystem): string {
  return `${formatNumber(value, measure, system)} ${unitFor(measure, system).symbol}`.trim();
}

/** Reads what someone typed into metric. Empty is undefined; not a number is NaN. */
export function parseNumber(
  typed: string,
  measure: Measure,
  system: UnitSystem,
): number | undefined {
  const text = typed.trim().replace(",", ".").replace("−", "-");
  if (!text) return undefined;
  if (!/^-?(\d+\.?\d*|\.\d+)$/.test(text)) return Number.NaN;
  // Floating point leaves crumbs such as 18.288000000000004.
  return Number(unitFor(measure, system).toMetric(Number(text)).toFixed(6));
}
