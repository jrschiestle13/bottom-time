import { describe, expect, it } from "vitest";
import type { DiveFields } from "./dive";
import { type Series, toDive } from "./source";
import { UddfWriter } from "./uddf";

const now = new Date("2026-12-24T10:00:00Z");
const enough = {
  date: "2026-03-12",
  entryTime: "09:05",
  maxDepthMeters: 18.4,
  durationSeconds: 2700,
};
const write = (...log: { fields: DiveFields; series?: Series }[]) => {
  const writer = new UddfWriter();
  const added = log.map(({ fields, series }, index) =>
    writer.add(toDive({ id: `d${index}`, version: 1, fields, sources: [] }), series),
  );
  return { content: writer.finish(now).join(""), dives: added.filter(Boolean).length };
};

describe("UddfWriter", () => {
  it("writes a dive in UDDF's units", () => {
    const { content } = write({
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
    expect(content.slice(content.indexOf("<profiledata>"))).toBe(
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
      { fields: { ...enough, date: "0000-01-01" } },
      { fields: { ...enough, maxDepthMeters: undefined } },
      { fields: { ...enough, durationSeconds: undefined } },
    );
    expect(result.dives).toBe(0);
    expect(result.content).not.toContain("<profiledata>");
    // 0 is a value.
    expect(
      write({ fields: { ...enough, maxDepthMeters: 0, minWaterTempCelsius: 0 } }).content,
    ).toMatch(/<lowesttemperature>273.15<.*<greatestdepth>0</);
  });

  it("writes the profile, with nothing where a sensor was silent", () => {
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

  it("leaves out readings that are too large to write", () => {
    const depthMeters = { seconds: [0], values: [1] };
    const huge = { seconds: [0], values: [Number.MAX_VALUE] };
    const low = { seconds: [0], values: [-Number.MAX_VALUE] };
    const series = { depthMeters, temperatureCelsius: huge, tankBar: [low] };
    expect(write({ fields: enough, series }).content).toContain(
      "<waypoint><depth>1</depth><divetime>0</divetime></waypoint>",
    );
  });

  it("writes how the dive was in UDDF's words", () => {
    const { content } = write({ fields: { ...enough, current: "strong", rating: 4 } });
    expect(content).toContain("<current>hard-current</current>");
    expect(write({ fields: { ...enough, current: "moderate" } }).content).toContain(
      "<current>moderate-current</current>",
    );
    expect(content).toContain("<rating><ratingvalue>8</ratingvalue></rating>");
  });

  it("writes everything else UDDF has a place for", () => {
    const { content } = write({
      fields: {
        ...enough,
        diveNumber: 7,
        airTempCelsius: 30,
        weightKilograms: 6,
        visibilityMeters: 25,
        avgDepthMeters: 11.5,
      },
    });
    expect(content).toContain(
      "<divenumber>7</divenumber><datetime>2026-03-12T09:05:00</datetime><airtemperature>303.15</airtemperature><equipmentused><leadquantity>6</leadquantity></equipmentused>",
    );
    expect(content).toContain("<visibility>25</visibility>");
    expect(content).toContain("<averagedepth>11.5</averagedepth>");
  });

  it("makes up no gas, no position and no tank", () => {
    const readings = { seconds: [0], values: [100] };
    const { content } = write({
      fields: { ...enough, latitude: 12, tanks: [{ startBar: 200 }, { startBar: 190 }] },
      series: { depthMeters: readings, tankBar: [readings, readings] },
    });
    expect(content.match(/<tankdata><tankpressurebegin>/g)).toHaveLength(2);
    expect(content).not.toMatch(/<mix|<site|<latitude|<tankpressure>/);
  });

  it("calls 21% air", () => {
    const tanks = [{ oxygenPercent: 21, startBar: 200 }];
    expect(write({ fields: { ...enough, tanks } }).content).toContain(
      "<name>Air</name><o2>0.21</o2>",
    );
  });

  it("writes a site once for all its dives", () => {
    const fields = { ...enough, siteName: "Karpata" };
    const { content } = write({ fields }, { fields });
    expect(content.match(/<site id=/g)).toHaveLength(1);
    expect(content.match(/<link ref="site-1"\/>/g)).toHaveLength(2);
    const at = (latitude: number) => ({ fields: { ...fields, latitude, longitude: -68 } });
    // A watch never starts at quite the same spot. Two reefs can share a name, though.
    expect(write(at(12), at(12.001)).content.match(/<site id=/g)).toHaveLength(1);
    expect(write(at(12), at(13)).content.match(/<site id=/g)).toHaveLength(2);
    // The one without would get a position nobody gave it.
    expect(write(at(12), { fields }).content.match(/<site id=/g)).toHaveLength(2);
  });

  it.each([
    [{ siteName: "KARPATA" }, 1],
    [{ siteName: "Salt Pier" }, 2],
    [{ place: "Bonaire" }, 2],
    [{ country: "Bonaire" }, 2],
  ])("compares the names of a site: %j", (other, sites) => {
    const fields = { ...enough, siteName: "Karpata" };
    const { content } = write({ fields }, { fields: { ...fields, ...other } });
    expect(content.match(/<site id=/g)).toHaveLength(sites);
  });

  it("names a site after its position if there is nothing else", () => {
    expect(write({ fields: { ...enough, latitude: 12, longitude: -68 } }).content).toContain(
      "<name>12, -68</name><geography><location>12, -68</location><latitude>12</latitude><longitude>-68</longitude></geography>",
    );
  });

  it("can hold any text", () => {
    const notes = 'Fish & <chips> "to go"\u0000\u000b \ud83d\udc20 \ud83d';
    expect(write({ fields: { ...enough, notes } }).content).toContain(
      '<para>Fish &amp; &lt;chips&gt; "to go" \ud83d\udc20 </para>',
    );
  });
});
