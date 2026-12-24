import { describe, expect, it } from "vitest";
import { format, formatDuration } from "./units";

describe("numbers for reading", () => {
  it("shows depths to line up in a column", () => {
    expect(format(18, "depth", "metric")).toBe("18.0 m");
    expect(format(18.29, "depth", "metric")).toBe("18.3 m");
    expect(format(18.29, "depth", "imperial")).toBe("60 ft");
    expect(format(-0.04, "depth", "metric")).toBe("0.0 m");
    expect(format(-0.4, "depth", "metric")).toBe("-0.4 m");
  });

  it("rounds what more decimals would only clutter", () => {
    expect(format(26.9, "temperature", "metric")).toBe("27 °C");
    expect(format(-0.4, "temperature", "metric")).toBe("0 °C");
    expect(format(26.9, "temperature", "imperial")).toBe("80 °F");
    expect(format(207.82, "pressure", "metric")).toBe("208 bar");
    expect(format(2657, "duration", "metric")).toBe("44 min");
    expect(format(5.25, "weight", "metric")).toBe("5.25 kg");
  });

  it("writes long times in hours", () => {
    expect(formatDuration(59 * 60)).toBe("59 min");
    expect(formatDuration(3600)).toBe("1 h 0 min");
    expect(formatDuration(53_160)).toBe("14 h 46 min");
  });
});
