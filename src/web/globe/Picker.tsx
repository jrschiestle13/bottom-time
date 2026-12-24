import { useEffect, useRef } from "react";
import type { Position, Unplaced } from "../../core/places";
import { createMap, STILL } from "./map";

/** Closer in than this, the middle of the map is somewhere in particular. */
const CLOSE_ENOUGH = 9;

interface Props {
  start: Unplaced["start"];
  /** Hears where the pin is, or undefined while the map shows too much for it to mean anything. */
  onMove: (position: Position | undefined) => void;
}

/** A map that moves under a pin, which works the same with a finger, a mouse and the arrow keys. */
export default function Picker({ start, onMove }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const move = useRef(onMove);
  move.current = onMove;
  const first = useRef(start);

  useEffect(() => {
    if (!box.current) return;
    const { position, exact } = first.current ?? {};
    const map = createMap(box.current, position ?? [-40, 15], position && (exact ? 14 : 9.5));
    const tell = () => {
      const { lng, lat } = map.getCenter().wrap();
      // About a metre.
      const spot: Position = [Number(lng.toFixed(5)), Number(lat.toFixed(5))];
      move.current(map.getZoom() >= CLOSE_ENOUGH ? spot : undefined);
    };
    map.on("moveend", tell);
    map.on("click", ({ lngLat }) => {
      const zoom = Math.max(map.getZoom(), Math.min(map.getZoom() + 3, 12));
      map.easeTo({ center: lngLat, zoom, animate: !matchMedia(STILL).matches });
    });
    map.getCanvas().setAttribute("aria-label", "Map. Arrow keys move it, plus and minus zoom.");
    tell();
    return () => map.remove();
  }, []);

  return (
    <>
      <div ref={box} className="globe-map" />
      <span className="picker-pin" aria-hidden="true" />
    </>
  );
}
