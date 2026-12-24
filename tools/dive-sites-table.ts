/** What is used of a record in OpenDiving Commons. */
export interface Record {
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

const HEADER = ["name", "place", "country", "latitude", "longitude", "other names"];

/** One line for each site, so that a new copy shows what changed. */
export function tableOf(records: Record[]): string {
  const locations = records.map(({ properties }) => (properties.location?.name ?? "").split(", "));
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
    const others = (properties.other_names ?? []).map(oneLine).join("|");
    return [oneLine(properties.name), place, country, latitude, longitude, others].join("\t");
  });
  // Mapped twice at the same spot.
  return `${[HEADER.join("\t"), ...new Set(lines.sort())].join("\n")}\n`;
}

const oneLine = (text: string) => text.replace(/[\s|]+/g, " ").trim();
