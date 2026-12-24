import { isNumber, type Loose, object } from "./loose";
import type { Position } from "./places";

/** Somewhere that OpenStreetMap knows by name. */
export interface Found {
  name: string;
  position: Position;
  /** How close the map goes. Less than SPOT for anything larger than a dive site, such as an island. */
  zoom: number;
}

/** Close enough to say that the middle of the map is the place itself. */
export const SPOT = 14;

/** Reads the answer of Nominatim, OpenStreetMap's search. */
export function readFound(answer: unknown): Found[] {
  if (!Array.isArray(answer)) return [];
  const found = new Map<string, Found>();
  for (const result of answer) {
    const { display_name, lat, lon, boundingbox } = object(result) ?? ({} as Loose);
    const name = typeof display_name === "string" ? display_name.trim() : "";
    const [latitude, longitude] = [coordinate(lat, 90), coordinate(lon, 180)];
    if (!name || latitude === undefined || longitude === undefined) continue;
    // An island and its municipality can have one name. The first is the more important.
    if (found.has(name)) continue;
    found.set(name, {
      name,
      position: [longitude, latitude],
      zoom: zoomFor(boundingbox, latitude),
    });
  }
  return [...found.values()];
}

/** The zoom at which all of it fits on a phone. */
function zoomFor(box: unknown, latitude: number): number {
  const [south, north, west, east] = (Array.isArray(box) ? box : []).map(Number);
  if (![south, north, west, east].every(isNumber)) return 9;
  const high =
    (Number(north) - Number(south)) / Math.max(Math.cos((latitude * Math.PI) / 180), 0.1);
  const wide = Number(east) - Number(west);
  // Across the date line it goes all around the world, as for Fiji, and says nothing.
  const span = Math.max(high, wide > 180 ? 0 : wide);
  // The world is 512 pixels wide at zoom 0, and a phone's map about 320.
  const zoom = Math.log2((360 * 320) / 512 / Math.max(span, 1e-6));
  return Math.round(Math.min(Math.max(zoom, 2), SPOT) * 10) / 10;
}

function coordinate(value: unknown, most: number): number | undefined {
  const read = typeof value === "string" && value.trim() ? Number(value) : value;
  return isNumber(read) && Math.abs(read) <= most ? read : undefined;
}
