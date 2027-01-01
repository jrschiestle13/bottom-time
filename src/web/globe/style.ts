import type {
  ExpressionSpecification,
  StyleSpecification,
  SymbolLayerSpecification,
} from "maplibre-gl";
import dots from "./land-dots.json";

/** Up to here one pin stands for a whole place, unless it is chosen; closer in, each site gets its own. */
export const SITES_FROM = 7;

/** From nothing to all of it (or the other way round) between two zoom levels. */
const fade = (from: number, start: number, to: number, end: number): ExpressionSpecification => [
  "interpolate",
  ["linear"],
  ["zoom"],
  from,
  start,
  to,
  end,
];

/**
 * Far out, the globe of docs/style.md: land in dots. Closer in it fades to satellite pictures, with the
 * sea tinted in our own blue so that reefs still show through. Where the pictures get too soft, a drawn
 * map is laid over them, and they stay on as a hint of what is there.
 */
export function mapStyle(dark: boolean, token: (name: string) => string): StyleSpecification {
  const label: Pick<SymbolLayerSpecification, "layout" | "paint"> = {
    layout: {
      "text-field": ["coalesce", ["get", "name:en"], ["get", "name"]],
      // Drawn by the browser itself, so it is the app's own type.
      "text-font": ["Inter Tight Variable"],
      "text-size": 14,
      "symbol-sort-key": ["get", "rank"],
    },
    paint: {
      "text-color": token("--map-text"),
      "text-halo-color": token("--map-halo"),
      "text-halo-width": 1.2,
    },
  };

  return {
    version: 8,
    projection: { type: "globe" },
    sources: {
      dots: {
        type: "geojson",
        data: { type: "MultiPoint", coordinates: dots },
        attribution: "Natural Earth",
      },
      satellite: {
        type: "raster",
        tiles: [
          "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless-2024_3857/default/g/{z}/{y}/{x}.jpg",
        ],
        tileSize: 256,
        maxzoom: 14,
        attribution:
          '<a href="https://cloudless.eox.at">Sentinel-2 cloudless by EOX</a> (contains modified Copernicus Sentinel data 2024)',
      },
      // Filled in once a site is chosen.
      routes: { type: "geojson", data: { type: "MultiLineString", coordinates: [] } },
      // It names its own sources.
      drawn: { type: "vector", url: "https://tiles.openfreemap.org/planet" },
    },
    layers: [
      {
        id: "ground",
        type: "background",
        // See-through as a globe, for what passes by behind the page. Solid once the pictures show.
        paint: { "background-color": token("--bg"), "background-opacity": fade(3.2, 0, 3.6, 1) },
      },
      {
        id: "satellite",
        type: "raster",
        source: "satellite",
        minzoom: 3,
        paint: {
          "raster-opacity": fade(3.2, 0, 4.8, 1),
          "raster-saturation": -0.35,
          "raster-hue-rotate": 8,
          ...(dark
            ? { "raster-brightness-max": 0.62, "raster-contrast": 0.05 }
            : { "raster-brightness-min": 0.12, "raster-contrast": -0.05 }),
        },
      },
      {
        id: "sea-tint",
        type: "fill",
        source: "drawn",
        "source-layer": "water",
        minzoom: 3,
        paint: {
          "fill-antialias": false,
          "fill-color": token(dark ? "--depth-4" : "--depth-2"),
          "fill-opacity": fade(3.2, 0, 4.8, dark ? 0.55 : 0.68),
        },
      },
      {
        id: "drawn-land",
        type: "background",
        minzoom: 13,
        paint: {
          "background-color": token("--map-land"),
          "background-opacity": fade(13, 0, 15, dark ? 0.55 : 0.45),
        },
      },
      {
        id: "drawn-sea",
        type: "fill",
        source: "drawn",
        "source-layer": "water",
        minzoom: 13,
        paint: {
          "fill-antialias": false,
          "fill-color": token(dark ? "--depth-4" : "--depth-2"),
          "fill-opacity": fade(13, 0, 15, 0.35),
        },
      },
      {
        id: "roads",
        type: "line",
        source: "drawn",
        "source-layer": "transportation",
        minzoom: 13,
        paint: { "line-color": token("--ink"), "line-opacity": fade(13, 0, 14.5, 0.45) },
      },
      {
        id: "coast",
        type: "line",
        source: "drawn",
        "source-layer": "water",
        minzoom: 4,
        paint: {
          "line-color": token("--map-coast"),
          "line-opacity": fade(4, 0, 6, 0.8),
        },
      },
      {
        id: "dots",
        type: "circle",
        source: "dots",
        maxzoom: 5,
        paint: {
          "circle-color": token("--land"),
          "circle-radius": ["interpolate", ["linear"], ["zoom"], 0, 1.4, 2, 3, 5, 7],
          "circle-opacity": fade(3, 1, 4.6, 0),
          "circle-pitch-alignment": "map",
        },
      },
      {
        id: "routes-edge",
        type: "line",
        source: "routes",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": token("--on-signal"), "line-width": 6 },
      },
      {
        id: "routes",
        type: "line",
        source: "routes",
        layout: { "line-join": "round", "line-cap": "round" },
        paint: { "line-color": token("--signal"), "line-width": 3 },
      },
      {
        id: "countries",
        type: "symbol",
        source: "drawn",
        "source-layer": "place",
        minzoom: 4,
        maxzoom: 7,
        filter: ["==", ["get", "class"], "country"],
        ...label,
      },
      {
        id: "towns",
        type: "symbol",
        source: "drawn",
        "source-layer": "place",
        minzoom: 6,
        filter: ["in", ["get", "class"], ["literal", ["city", "town", "village", "island"]]],
        ...label,
      },
    ],
  };
}
