/**
 * Renews `src/web/globe/sea-cells.json`, which tells the dive boat where the sea is. It takes the 1:10m land of
 * Natural Earth (public domain) as GeoJSON:
 *
 *     curl -O https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson
 *     node tools/sea-cells.ts ne_10m_land.geojson
 */
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

type Ring = [longitude: number, latitude: number][];
export interface Land {
  features: { geometry: { type: string; coordinates: Ring[] | Ring[][] } }[];
}

/** Where lines of latitude go from sea to land and back, from west to east. The first line is half a gap off the pole. */
export function shores(land: Land, gap: number) {
  const lines = Array.from({ length: Math.round(180 / gap) }, (): number[] => []);
  const rings = land.features.flatMap(({ geometry }) =>
    geometry.type === "Polygon"
      ? (geometry.coordinates as Ring[])
      : (geometry.coordinates as Ring[][]).flat(),
  );
  for (const ring of rings)
    for (const [index, [lon, lat]] of ring.entries()) {
      const [toLon, toLat] = ring[index + 1] ?? [lon, lat];
      // In lines from the pole. Each end counts for only one of the two parts of coast that meet there.
      const [from, to] = [(90 - lat) / gap - 0.5, (90 - toLat) / gap - 0.5];
      for (let line = Math.ceil(Math.min(from, to)); line < Math.max(from, to); line++)
        lines[line]?.push(lon + ((line - from) / (to - from)) * (toLon - lon));
    }
  for (const line of lines) line.sort((a, b) => a - b);
  return lines;
}

/** Rows from the north pole, each from the date line eastwards, as lengths of runs: not, then so, then not again. */
function runsOf(degrees: number, isSo: (west: number, row: number) => boolean) {
  const runs = [0];
  let before = false;
  for (let row = 0; row < 180 / degrees; row++)
    for (let west = -180; west < 180; west += degrees) {
      const now = isSo(west, row);
      if (now !== before) runs.push(0);
      before = now;
      runs[runs.length - 1] = (runs.at(-1) ?? 0) + 1;
    }
  return runs;
}

const isSea = (shores: number[], longitude: number) =>
  shores.filter((lon) => lon < longitude).length % 2 === 0;

/** How many lines are looked at in each small cell. */
const LINES = 10;

export function cellsOf(land: Land) {
  const middles = shores(land, 0.5);
  const lines = shores(land, 0.25 / LINES);
  return {
    /** Half a degree each. Whether the middle is sea. */
    sea: runsOf(0.5, (west, row) => isSea(middles[row] ?? [], west + 0.25)),
    /** A quarter of a degree each. Whether there is any sea in it. */
    coast: runsOf(0.25, (west, row) =>
      lines
        .slice(row * LINES, (row + 1) * LINES)
        .some((line) => isSea(line, west) || line.some((lon) => lon >= west && lon < west + 0.25)),
    ),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [from] = process.argv.slice(2);
  if (!from) throw new Error("Which file? See the top of this one.");
  const cells = cellsOf(JSON.parse(readFileSync(from, "utf8")));
  // In lines, because the formatter would give each number one of its own.
  writeFileSync(
    new URL("../src/web/globe/sea-cells.json", import.meta.url),
    `${JSON.stringify(cells)}\n`,
  );
}
