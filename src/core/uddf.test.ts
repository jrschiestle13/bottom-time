import { describe, expect, it } from "vitest";
import type { DiveFields } from "./dive";
import { type Series, toDive } from "./source";
import { writeUddf } from "./uddf";

const now = new Date("2026-12-24T10:00:00Z");
const enough = {
  date: "2026-03-12",
  entryTime: "09:05",
  maxDepthMeters: 18.4,
  durationSeconds: 2700,
};
const write = (...log: { fields: DiveFields; series?: Series }[]) =>
  writeUddf(
    log.map(({ fields, series }, index) => ({
      dive: toDive({ id: `d${index}`, version: 1, fields, sources: [] }),
      series,
    })),
    now,
  );

describe("writeUddf", () => {
  it("writes a dive in UDDF's units", () => {
    const { content = "" } = write({
      fields: {
        ...enough,
        utcOffsetMinutes: -240,
        siteName: "Salt Pier",
        place: "Bonaire",
        country: "Caribbean Netherlands",
        latitude: 12.08,
        longitude: -68.28,
        minWaterTempCelsius: 27,
        tanks: [{ volumeLiters: 11.1, oxygenPercent: 32, startBar: 200, endBar: 50 }],
      },
    });
    expect(content).toContain("<datetime>2026-03-12T09:05:00</datetime>");
    expect(content).toContain("<greatestdepth>18.4</greatestdepth>");
    expect(content).toContain("<diveduration>2700</diveduration>");
    expect(content).toContain("<lowesttemperature>300.15</lowesttemperature>");
    expect(content).toContain(
      '<tankdata><link ref="mix-1"/><tankvolume>0.0111</tankvolume><tankpressurebegin>20000000</tankpressurebegin><tankpressureend>5000000</tankpressureend></tankdata>',
    );
    expect(content).toContain('<mix id="mix-1"><name>32% oxygen</name><o2>0.32</o2></mix>');
    expect(content).toContain(
      '<site id="site-1"><name>Salt Pier</name><geography><location>Bonaire</location><address><country>Caribbean Netherlands</country></address><latitude>12.08</latitude><longitude>-68.28</longitude></geography></site>',
    );
  });

  it("writes only what is known of a sparse dive", () => {
    const { content, dives } = write({ fields: { ...enough, tanks: [{ volumeLiters: 12 }] } });
    expect(dives).toBe(1);
    expect(content?.slice(content.indexOf("<profiledata>"))).toBe(
      '<profiledata><repetitiongroup id="group-d0"><dive id="dive-d0"><informationbeforedive><datetime>2026-03-12T09:05:00</datetime></informationbeforedive><informationafterdive><greatestdepth>18.4</greatestdepth><diveduration>2700</diveduration></informationafterdive></dive></repetitiongroup></profiledata></uddf>\n',
    );
    expect(content).not.toMatch(/<divesite|<gasdefinitions/);
  });

  it("leaves out a dive without what UDDF insists on, and makes nothing up", () => {
    const { date: _, ...undated } = enough;
    const { entryTime: __, ...timeless } = enough;
    const result = write(
      { fields: {} },
      { fields: undated },
      { fields: timeless },
      { fields: { ...enough, date: "2014-07" } },
      { fields: { ...enough, maxDepthMeters: undefined } },
      { fields: { ...enough, durationSeconds: undefined } },
    );
    expect(result).toEqual({ dives: 0 });
    // 0 is a value.
    expect(
      write({ fields: { ...enough, maxDepthMeters: 0, minWaterTempCelsius: 0 } }).content,
    ).toMatch(/<lowesttemperature>273.15<.*<greatestdepth>0</);
  });

  it("writes the profile, with only what was measured", () => {
    const series: Series = {
      depthMeters: { seconds: [0, 10, 500], values: [0, 5.5, 3] },
      temperatureCelsius: { seconds: [0, 20], values: [28, 26] },
      tankBar: [{ seconds: [10], values: [199.5] }],
    };
    expect(write({ fields: enough, series }).content).toContain(
      "<samples><waypoint><depth>0</depth><divetime>0</divetime><temperature>301.15</temperature></waypoint>" +
        "<waypoint><depth>5.5</depth><divetime>10</divetime><tankpressure>19950000</tankpressure><temperature>300.15</temperature></waypoint>" +
        "<waypoint><depth>3</depth><divetime>500</divetime></waypoint></samples>",
    );
  });

  it("writes a site once for all its dives", () => {
    const fields = { ...enough, siteName: "Karpata" };
    const { content } = write({ fields }, { fields });
    expect(content?.match(/<site id=/g)).toHaveLength(1);
    expect(content?.match(/<link ref="site-1"\/>/g)).toHaveLength(2);
  });

  it("can hold any text", () => {
    const notes = 'Fish & <chips> "to go"\u0000\u000b \ud83d\udc20 \ud83d';
    expect(write({ fields: { ...enough, notes } }).content).toContain(
      '<para>Fish &amp; &lt;chips&gt; "to go" \ud83d\udc20 </para>',
    );
  });
});
