import { type GeoJSONSource, type Map as MapLibre, Marker } from "maplibre-gl";
import { useEffect, useRef, useState } from "react";
import { distanceKm, type Place, type Position, type Site } from "../../core/places";
import { BackArrow } from "../BackLink";
import { STILL } from "../motion/stage";
import { remembered } from "../trail";
import { Boat } from "./Boat";
import type { WayBack } from "./GlobePage";
import { createMap, wholeGlobe } from "./map";
import { seaRoute } from "./sea";
import { SITES_FROM } from "./style";

interface Props {
  places: Place[];
  /** The key of the chosen place, and of the chosen site in it. */
  chosen: string | undefined;
  chosenSite: string | undefined;
  /** Whether the map fills the window. */
  large: boolean;
  /** Routes swum at the chosen site. */
  tracks: Position[][];
  /** The way out of what was chosen. */
  back: WayBack | undefined;
  onChoose: (place: Place, site?: Site) => void;
}

/** This much closer than the whole globe, there is something to go back out from. */
const ZOOMED_IN = 0.7;

/** What the map showed when a page was left, to find it like that again. */
const view = () => remembered<{ center: Position; zoom: number }>("view");

/** Back out to the whole globe, over the same place. */
function showWhole(map: MapLibre) {
  const { lng, lat } = map.getCenter();
  const animate = !matchMedia(STILL).matches;
  map.flyTo({ center: [lng, lat], zoom: wholeGlobe(map.getContainer(), lat), animate });
}

/** A shorter way isn't worth a boat, in kilometres. */
const SHORTEST_VOYAGE = 400;
/** How long the map takes with a boat, in milliseconds. */
const VOYAGE_MS = 6000;
/** Slower at first than the map goes by itself, because the boat is seen only until it comes down to the place. */
const voyageEasing = (time: number) => (time * time * (3 - 2 * time)) ** 1.3;

/**
 * Goes to one site, or to where all positions are in view, as close as `maxZoom`. Along with a boat, it goes by way
 * of the whole globe.
 */
function goTo(map: MapLibre, positions: Position[], maxZoom = 12, withBoat = false) {
  const [first] = positions;
  if (!first) return;
  // The dives that open beside the larger map have just made it smaller.
  map.resize();
  const animate = !matchMedia(STILL).matches;
  const flight = withBoat && {
    minZoom: wholeGlobe(map.getContainer(), (first[1] + map.getCenter().lat) / 2),
    duration: VOYAGE_MS,
    easing: voyageEasing,
  };
  if (positions.length === 1) {
    map.flyTo({ center: first, zoom: Math.max(map.getZoom(), 11), animate, ...flight });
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
    { padding: 70, maxZoom, animate, ...flight },
  );
}

/** The globe, which becomes a flat map as you zoom in. Loaded apart from the rest, because it is large. */
export default function Globe({
  places,
  chosen,
  chosenSite,
  large,
  tracks,
  back,
  onChoose,
}: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MapLibre>();
  const [near, setNear] = useState(false);
  const [isZoomedIn, setIsZoomedIn] = useState(false);
  /** On its way to the whole globe, which needs no button any more. */
  const [isZoomingOut, setIsZoomingOut] = useState(false);
  const choose = useRef(onChoose);
  choose.current = onChoose;
  const target = places.find(({ key }) => key === chosen);
  const [last] = useState(() => view().get());
  const start = useRef((target ?? places.find(({ position }) => position))?.position);

  useEffect(() => {
    if (!box.current) return;
    const created = createMap(box.current, last?.center ?? start.current ?? [-40, 15], last?.zoom);
    const zoomed = () => {
      const zoom = created.getZoom();
      const whole = wholeGlobe(created.getContainer(), created.getCenter().lat);
      setNear(zoom >= SITES_FROM);
      setIsZoomedIn(zoom > whole + ZOOMED_IN);
    };
    zoomed();
    created.on("zoom", zoomed);
    created.on("moveend", () => {
      setIsZoomingOut(false);
      const { lng, lat } = created.getCenter();
      view().set({ center: [lng, lat], zoom: created.getZoom() });
    });
    // On its way somewhere it is no view to come back to.
    created.on("movestart", () => view().set(undefined));
    setMap(created);
    return () => created.remove();
  }, [last]);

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
  /** As far as the dives say. A lake near the coast looks like the coast from far away. */
  const isLake = (site ?? target)?.dives.every(({ waterType }) => waterType === "fresh") ?? false;
  /** Where the boat is, or will be in a moment. At first that is where the globe opens. */
  const port = useRef(start.current);
  const [route, setRoute] = useState<Position[]>();
  const before = useRef<{ seen: string | undefined; large: boolean }>({
    seen: last && seen,
    large,
  });
  /** Until something else is chosen, the map stays as it was left. */
  const isAsLeft = useRef(last !== undefined);
  useEffect(() => {
    if (!map) return;
    const same = before.current.seen === seen;
    // In another size, what was chosen can be out of view.
    if (same && (before.current.large === large || !seen)) return;
    before.current = { seen, large };
    isAsLeft.current = false;
    if (seen) {
      // Routes that are there already were in view as a whole.
      if (same && tracks.length > 0) goTo(map, tracks.flat(), 16);
      else {
        const positions: Position[] = JSON.parse(seen);
        if (same) return goTo(map, positions);
        const [from, to] = [port.current, isLake ? undefined : positions[0]];
        port.current = to;
        const isFar = from && to && distanceKm(from, to) > SHORTEST_VOYAGE;
        const way = isFar && !matchMedia(STILL).matches ? seaRoute(from, to) : undefined;
        setRoute(way);
        goTo(map, positions, 12, way !== undefined);
      }
      return;
    }
    showWhole(map);
    setIsZoomingOut(map.isMoving());
  }, [map, seen, large, tracks, isLake]);

  useEffect(() => {
    if (!map) return;
    const draw = () =>
      map
        .getSource<GeoJSONSource>("routes")
        ?.setData({ type: "MultiLineString", coordinates: tracks });
    draw();
    // Not there yet at first, and emptied when the theme changes.
    map.on("styledata", draw);
    if (tracks.length > 0 && !isAsLeft.current) goTo(map, tracks.flat(), 16);
    return () => {
      map.off("styledata", draw);
    };
  }, [map, tracks]);

  return (
    <>
      <div ref={box} className="globe-map" data-routes={tracks.length > 0} />
      {map && (back || (isZoomedIn && !isZoomingOut && !chosen)) && (
        <button
          type="button"
          className="button back-button globe-back"
          onClick={() => {
            if (back) return back.go();
            // This button goes away.
            map.getCanvas().focus({ preventScroll: true });
            showWhole(map);
            setIsZoomingOut(map.isMoving());
          }}
        >
          <BackArrow />
          {back?.name ?? "Whole globe"}
        </button>
      )}
      {map && route && (
        <Boat
          map={map}
          route={route}
          onMove={(position) => {
            port.current = position;
          }}
          onDone={() => setRoute(undefined)}
        />
      )}
    </>
  );
}
