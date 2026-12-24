import { Map as MapLibre, NavigationControl, setWorkerUrl } from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import type { Position } from "../../core/places";
import "./Globe.css";
import { mapStyle } from "./style";

setWorkerUrl(workerUrl);

const DARK = "(prefers-color-scheme: dark)";
export const STILL = "(prefers-reduced-motion: reduce)";

/** The zoom at which the whole globe is just inside the box. */
export function wholeGlobe({ clientWidth, clientHeight }: HTMLElement, latitude: number): number {
  const circumference = Math.min(clientWidth, clientHeight) * 0.92 * Math.PI;
  // At one zoom level it is drawn larger towards the poles.
  return Math.log2((circumference * Math.cos((latitude * Math.PI) / 180)) / 512);
}

/** A map in the app's style that follows the theme. Without a zoom level it shows the whole globe. */
export function createMap(box: HTMLElement, center: Position, zoom?: number): MapLibre {
  const colours = getComputedStyle(box);
  const theme = matchMedia(DARK);
  const style = () => mapStyle(theme.matches, (name) => colours.getPropertyValue(name).trim());
  const map = new MapLibre({
    container: box,
    style: style(),
    center,
    zoom: zoom ?? wholeGlobe(box, center[1]),
    minZoom: -2,
    maxZoom: 17,
    // Folded up, the credits would be out of sight, and the pictures are free only with credit.
    attributionControl: { compact: false },
    transformRequest: (url) => ({ url, referrerPolicy: "no-referrer" }),
    dragRotate: false,
    pitchWithRotate: false,
  });
  map.touchZoomRotate.disableRotation();
  map.addControl(new NavigationControl({ showCompass: false }), "top-left");
  const restyle = () => map.setStyle(style());
  theme.addEventListener("change", restyle);
  map.on("remove", () => theme.removeEventListener("change", restyle));
  return map;
}
