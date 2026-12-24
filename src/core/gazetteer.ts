import { isNumber, type Loose, object } from "./loose";
import type { Position } from "./places";

/** Somewhere that OpenStreetMap knows by name. */
export interface Found {
  name: string;
  position: Position;
  /** How close the map goes to show all of it. */
  zoom: number;
  /** Whether its middle can be the dive site itself, as with a jetty and not with an island. */
  isSpot: boolean;
}

/** Closer in than this, the middle of the map is somewhere in particular. */
export const CLOSE_ENOUGH = 9;

/** No closer than this at once, to see what is around. */
export const CLOSEST = 14;

/** About 200 metres, in degrees. */
const SPOT = 0.002;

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
    const size = sizeOf(boundingbox, latitude);
    found.set(name, {
      name,
      position: [longitude, latitude],
      zoom: size === undefined ? 9 : zoomFor(size),
      isSpot: size !== undefined && size <= SPOT,
    });
  }
  return [...found.values()];
}

/** The larger of its height and width, both in degrees of longitude. */
function sizeOf(box: unknown, latitude: number): number | undefined {
  const [south, north, west, east] = Array.isArray(box) ? box.map(Number) : [];
  if (!isNumber(south) || !isNumber(north) || !isNumber(west) || !isNumber(east)) return undefined;
  const high = (north - south) / Math.max(Math.cos((latitude * Math.PI) / 180), 0.1);
  const wide = east - west;
  // Across the date line it goes all around the world, as for Fiji, and says nothing.
  return Math.max(high, wide > 180 ? 0 : wide);
}

/** The zoom at which that much fits on a phone. */
function zoomFor(degrees: number): number {
  // The world is 512 pixels wide at zoom 0, and a phone's map about 320.
  const zoom = Math.log2((360 * 320) / 512 / Math.max(degrees, 1e-6));
  return Math.round(Math.min(Math.max(zoom, 2), CLOSEST) * 10) / 10;
}

function coordinate(value: unknown, most: number): number | undefined {
  const read = typeof value === "string" && value.trim() ? Number(value) : value;
  return isNumber(read) && Math.abs(read) <= most ? read : undefined;
}
