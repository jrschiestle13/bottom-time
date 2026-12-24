import { useEffect, useRef } from "react";
import { SPOT } from "../../core/gazetteer";
import type { Position, Unplaced } from "../../core/places";
import { createMap, STILL } from "./map";

/** Closer in than this, the middle of the map is somewhere in particular. */
const CLOSE_ENOUGH = 9;

/** To about a metre. */
const rounded = (degrees: number) => Number(degrees.toFixed(5));

interface Props {
  start: Unplaced["start"];
  /** Where to go when it changes. */
  target: Target | undefined;
  /** Hears where the pin is, or undefined while that says nothing. */
  onMove: (spot: Spot | undefined) => void;
}

export interface Target {
  position: Position;
  /** Less than SPOT for an area, whose middle is only where to start looking. */
  zoom: number;
}

export interface Spot {
  position: Position;
  /** False while the map glides, when the pin isn't yet where it was sent. */
  isStill: boolean;
}

/** A map that moves under a pin, which works the same with a finger, a mouse and the arrow keys. */
export default function Picker({ start, target, onMove }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const move = useRef(onMove);
  move.current = onMove;
  const first = useRef(start);
  const shown = useRef<ReturnType<typeof createMap>>(undefined);
  const guess = useRef<number[]>(undefined);

  useEffect(() => {
    if (!box.current) return;
    const { position, from } = first.current ?? {};
    const map = createMap(
      box.current,
      position ?? [-40, 15],
      position && (from === "area" ? 9.5 : SPOT),
    );
    shown.current = map;
    const middle = (): Position => {
      const { lng, lat } = map.getCenter().wrap();
      return [rounded(lng), rounded(lat)];
    };
    // The middle of an area is only where to start looking.
    guess.current = from === "area" ? middle() : undefined;
    const tell = (isStill: boolean) => {
      const position = middle();
      const isGuess = position.join() === guess.current?.join();
      const says = map.getZoom() >= CLOSE_ENOUGH && !isGuess;
      move.current(says ? { position, isStill } : undefined);
    };
    map.on("move", () => tell(false));
    map.on("moveend", () => tell(true));
    map.on("click", ({ lngLat }) => {
      const zoom = Math.max(map.getZoom(), Math.min(map.getZoom() + 3, 12));
      map.easeTo({ center: lngLat, zoom, animate: !matchMedia(STILL).matches });
    });
    map.getCanvas().setAttribute("aria-label", "Map. Arrow keys move it, plus and minus zoom.");
    tell(true);
    return () => map.remove();
  }, []);

  useEffect(() => {
    if (!target) return;
    const { position, zoom } = target;
    // A spot was chosen, so it is no guess any more, even if the map was there already.
    guess.current = zoom < SPOT ? position.map(rounded) : undefined;
    shown.current?.jumpTo({ center: position, zoom });
  }, [target]);

  return (
    <>
      <div ref={box} className="globe-map" />
      <span className="picker-pin" aria-hidden="true" />
    </>
  );
}
