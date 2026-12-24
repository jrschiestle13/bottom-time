import { Map as MapLibre, Marker, NavigationControl, setWorkerUrl } from "maplibre-gl";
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
  onChoose: (place: Place, site?: Site) => void;
}

const DARK = "(prefers-color-scheme: dark)";
const STILL = "(prefers-reduced-motion: reduce)";

/** The globe, which becomes a flat map as you zoom in. Loaded apart from the rest, because it is large. */
export default function Globe({ places, chosen, chosenSite, onChoose }: Props) {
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
    const { clientWidth, clientHeight } = box.current;
    const center = start.current ?? [-40, 15];
    // The whole globe, just inside the box. At one zoom level it is drawn larger towards the poles.
    const circumference = Math.min(clientWidth, clientHeight) * 0.92 * Math.PI;
    const zoom = Math.log2((circumference * Math.cos((center[1] * Math.PI) / 180)) / 512);
    const created = new MapLibre({
      container: box.current,
      style: style(),
      center,
      zoom,
      minZoom: -2,
      maxZoom: 17,
      attributionControl: { compact: true },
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
      return new Marker({ element: button, opacityWhenCovered: "0" })
        .setLngLat(position)
        .addTo(map);
    };
    const pins = places.flatMap((place) => {
      const { key, name = "Unnamed place", position, sites } = place;
      if (near) {
        return sites.map((site) => {
          const on = site.key === chosenSite;
          const go = () => choose.current(place, site);
          return pin(site.name ?? "Unnamed site", site.position, on, go);
        });
      }
      if (!position) return [];
      return pin(name, position, key === chosen, () => choose.current(place));
    });
    return () => {
      for (const one of pins) one.remove();
    };
  }, [map, places, near, chosen, chosenSite]);

  // Goes to what was chosen: a place with all its sites in view, or one site.
  const site = target?.sites.find(({ key }) => key === chosenSite);
  const seen = JSON.stringify(site ? [site.position] : target?.sites.map((one) => one.position));
  const before = useRef<string>(undefined);
  useEffect(() => {
    if (!map || before.current === seen) return;
    before.current = seen;
    const positions: Position[] = seen ? JSON.parse(seen) : [];
    const [first] = positions;
    if (!first) return;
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
  }, [map, seen]);

  return <div ref={box} className="globe-map" />;
}
