import { createContext, type ReactNode, use, useState } from "react";
import type { UnitSystem } from "../core/units";

const KEY = "units";

const UnitsContext = createContext<[UnitSystem, (units: UnitSystem) => void]>(["metric", () => {}]);

/** Remembered on this device only. Everything is stored as metric either way. */
export function UnitsProvider({ children }: { children: ReactNode }) {
  const [units, setUnits] = useState<UnitSystem>(() =>
    localStorage.getItem(KEY) === "imperial" ? "imperial" : "metric",
  );
  const change = (next: UnitSystem) => {
    localStorage.setItem(KEY, next);
    setUnits(next);
  };
  return <UnitsContext value={[units, change]}>{children}</UnitsContext>;
}

export const useUnits = () => use(UnitsContext);

const CHOICES: [UnitSystem, string][] = [
  ["metric", "Metric"],
  ["imperial", "Imperial"],
];

export function UnitsSwitch() {
  const [units, setUnits] = useUnits();
  return (
    <fieldset className="choices">
      <legend className="visually-hidden">Units</legend>
      {CHOICES.map(([value, label]) => (
        <button
          key={value}
          type="button"
          className="choice"
          aria-pressed={units === value}
          onClick={() => setUnits(value)}
        >
          {label}
        </button>
      ))}
    </fieldset>
  );
}
