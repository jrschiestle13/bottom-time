/** What is used of a record in OpenDiving Commons. */
export interface SiteRecord {
  geometry: { coordinates: number[] };
  properties: { name: string; location?: { name?: string }; other_names?: string[] };
}

/** Countries as divers write them, where the records follow a map for geographers. */
const COUNTRIES = new Map([
  ["United States of America", "United States"],
  ["The Bahamas", "Bahamas"],
  ["Federated States of Micronesia", "Micronesia"],
  ["Akrotiri Sovereign Base Area", "Cyprus"],
  ["Dhekelia Cantonment", "Cyprus"],
]);
const CARIBBEAN_NETHERLANDS = ["Bonaire", "Saba", "Sint Eustatius"];

/** Misspelled there, and better among the wrecks from NOAA. */
const LEFT_OUT = "Paposse (Wrack)";

/** The table is also a file of its own on every deployment, so its licence goes with it. */
const NOTICE =
  "# © OpenDiving Commons contributors, © OpenStreetMap contributors. Open Database License 1.0: https://opendatacommons.org/licenses/odbl/1-0/";
const HEADER = ["name", "place", "country", "latitude", "longitude", "other names"];

/** One line for each site, so that a new copy shows what changed. */
export function tableOf(all: SiteRecord[]): string {
  const records = all.filter(({ properties }) => properties.name !== LEFT_OUT);
  const locations = records.map(({ properties }) =>
    oneLine(properties.location?.name ?? "").split(", "),
  );
  const countries = new Set([
    ...locations.filter((parts) => parts.length > 1).map((parts) => parts.at(-1)),
    ...COUNTRIES.keys(),
  ]);
  const lines = records.map(({ geometry, properties }, index) => {
    const parts = locations[index] ?? [];
    // With one part only, that can be either.
    const last = parts.length > 1 || countries.has(parts[0]) ? (parts.pop() ?? "") : "";
    const place = parts.join(", ");
    const country = CARIBBEAN_NETHERLANDS.includes(place)
      ? "Caribbean Netherlands"
      : (COUNTRIES.get(last) ?? last);
    // Five decimals are a metre.
    const [longitude = "", latitude = ""] = geometry.coordinates.map((degrees) =>
      String(Number(degrees.toFixed(5))),
    );
    // Some are several names in one, or start with the guide they are from.
    const [name = "", ...more] = properties.name
      .split(";")
      .map((part) => oneLine(part).replace(/^Diving the [^/]+\//, ""))
      .filter(Boolean);
    const others = [...more, ...(properties.other_names ?? []).map(oneLine)].join("|");
    return [name, place, country, latitude, longitude, others].join("\t");
  });
  // Mapped twice at the same spot.
  return `${[NOTICE, HEADER.join("\t"), ...new Set(lines.sort())].join("\n")}\n`;
}

const oneLine = (text: string) => text.replace(/[\s|]+/g, " ").trim();
