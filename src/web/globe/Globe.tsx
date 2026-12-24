import {
  type GeoJSONSource,
  Map as MapLibre,
  Marker,
  NavigationControl,
  setWorkerUrl,
} from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url";
import { useEffect, useRef, useState } from "react";
import type { Place, Position, Site } from "../../core/places";
import "./Globe.css";
import { mapStyle, SITES_FROM } from "./style";

setWorkerUrl(workerUrl);

interface Props {
  places: Place[];
  /** The key of the chosen place, and of the chosen site in it. */
  chosen: string | undefined;
  chosenSite: string | undefined;
  /** Routes swum at the chosen site. */
  tracks: Position[][];
  onChoose: (place: Place, site?: Site) => void;
}

const DARK = "(prefers-color-scheme: dark)";
const STILL = "(prefers-reduced-motion: reduce)";

/** The zoom at which the whole globe is just inside the box. */
function wholeGlobe({ clientWidth, clientHeight }: HTMLElement, latitude: number): number {
  const circumference = Math.min(clientWidth, clientHeight) * 0.92 * Math.PI;
  // At one zoom level it is drawn larger towards the poles.
  return Math.log2((circumference * Math.cos((latitude * Math.PI) / 180)) / 512);
}

/** Goes to one site, or to where all of them are in view. */
function goTo(map: MapLibre, positions: Position[]) {
  const [first] = positions;
  if (!first) return;
  // The dives that open beside the larger map have just made it smaller.
  map.resize();
  const animate = !matchMedia(STILL).matches;
  if (positions.length === 1) {
    map.flyTo({ center: first, zoom: Math.max(map.getZoom(), 11), animate });
    return;
  }
  // Counted from the first one, so that sites on both sides of the date line stay together.
  const longitudes = positions.map(([lon]) => first[0] + ((lon - first[0] + 540) % 360) - 180);
  const latitudes = positions.map(([, lat]) => lat);
  map.fitBounds(
    [
      [Math.min(...longitudes), Math.min(...latitudes)],
      [Math.max(...longitudes), Math.max(...latitudes)],
    ],
    { padding: 70, maxZoom: 12, animate },
  );
}

/** The globe, which becomes a flat map as you zoom in. Loaded apart from the rest, because it is large. */
export default function Globe({ places, chosen, chosenSite, tracks, onChoose }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre>();
  const [near, setNear] = useState(false);
  const choose = useRef(onChoose);
  choose.current = onChoose;
  const target = places.find(({ key }) => key === chosen);
  const start = useRef((target ?? places.find(({ position }) => position))?.position);

  useEffect(() => {
    if (!box.current) return;
    const colours = getComputedStyle(box.current);
    const theme = matchMedia(DARK);
    const style = () => mapStyle(theme.matches, (name) => colours.getPropertyValue(name).trim());
    const center = start.current ?? [-40, 15];
    const created = new MapLibre({
      container: box.current,
      style: style(),
      center,
      zoom: wholeGlobe(box.current, center[1]),
      minZoom: -2,
      maxZoom: 17,
      // Folded up, the credits would be out of sight, and the pictures are free only with credit.
      attributionControl: { compact: false },
      transformRequest: (url) => ({ url, referrerPolicy: "no-referrer" }),
      dragRotate: false,
      pitchWithRotate: false,
    });
    created.touchZoomRotate.disableRotation();
    created.addControl(new NavigationControl({ showCompass: false }), "top-left");
    created.on("zoom", () => setNear(created.getZoom() >= SITES_FROM));
    const restyle = () => created.setStyle(style());
    theme.addEventListener("change", restyle);
    setMap(created);
    return () => {
      theme.removeEventListener("change", restyle);
      created.remove();
    };
  }, []);

  useEffect(() => {
    if (!map) return;
    const pin = (name: string, position: Position, on: boolean, go: () => void) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "pin";
      // The list beside the map leads to the same dives, in an order that makes sense from a keyboard.
      button.tabIndex = -1;
      button.setAttribute("aria-pressed", String(on));
      const label = document.createElement("span");
      label.className = "pin-label";
      label.textContent = name;
      button.append(label);
      button.addEventListener("click", go);
      // Towards the middle of the map, or a long name would be cut off at its right edge.
      button.addEventListener("pointerenter", () => {
        const { left, width } = map.getContainer().getBoundingClientRect();
        const onRight = button.getBoundingClientRect().left > left + width / 2;
        label.classList.toggle("pin-label-left", onRight);
      });
      return new Marker({ element: button, opacityWhenCovered: "0" })
        .setLngLat(position)
        .addTo(map);
    };
    const pins = places.flatMap((place) => {
      const { key, name = "Unnamed place", position, sites } = place;
      // A chosen place always shows its sites: they can be too far apart to get close to them all.
      if (near || (key === chosen && sites.length > 1)) {
        return sites.map((site) => {
          const on = site.key === chosenSite || (key === chosen && sites.length === 1);
          const label = site.name ?? (sites.length === 1 ? name : "Unnamed site");
          const go = () => {
            choose.current(place, site);
            goTo(map, [site.position]);
          };
          return pin(label, site.position, on, go);
        });
      }
      if (!position) return [];
      return pin(name, position, key === chosen, () => {
        choose.current(place);
        // Also when it was chosen already, and the map has been moved away since.
        goTo(
          map,
          sites.map((site) => site.position),
        );
      });
    });
    return () => {
      for (const one of pins) one.remove();
    };
  }, [map, places, near, chosen, chosenSite]);

  // Goes to what was chosen, and back out to the whole globe when nothing is.
  const site = target?.sites.find(({ key }) => key === chosenSite);
  const seen = JSON.stringify(site ? [site.position] : target?.sites.map((one) => one.position));
  const before = useRef<string>(undefined);
  useEffect(() => {
    if (!map || before.current === seen) return;
    before.current = seen;
    if (seen) {
      goTo(map, JSON.parse(seen));
      return;
    }
    const { lng, lat } = map.getCenter();
    const animate = !matchMedia(STILL).matches;
    map.flyTo({ center: [lng, lat], zoom: wholeGlobe(map.getContainer(), lat), animate });
  }, [map, seen]);

  useEffect(() => {
    if (!map) return;
    const draw = () =>
      map
        .getSource<GeoJSONSource>("routes")
        ?.setData({ type: "MultiLineString", coordinates: tracks });
    draw();
    // Not there yet at first, and emptied when the theme changes.
    map.on("styledata", draw);
    const points = tracks.flat();
    if (points.length > 0) {
      const [longitudes, latitudes] = [points.map(([lon]) => lon), points.map(([, lat]) => lat)];
      map.fitBounds(
        [
          [Math.min(...longitudes), Math.min(...latitudes)],
          [Math.max(...longitudes), Math.max(...latitudes)],
        ],
        { padding: 70, maxZoom: 16, animate: !matchMedia(STILL).matches },
      );
    }
    return () => {
      map.off("styledata", draw);
    };
  }, [map, tracks]);

  return <div ref={box} className="globe-map" data-routes={tracks.length > 0} />;
}
