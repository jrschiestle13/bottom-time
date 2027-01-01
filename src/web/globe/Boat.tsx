import type { Map as MapLibre } from "maplibre-gl";
import { useEffect, useRef } from "react";
import type { Position } from "../../core/places";
import { play } from "../motion/stage";
import "./Boat.css";
import { voyage, Way } from "./voyage";

interface Props {
  map: MapLibre;
  route: Position[];
  onMove: (position: Position) => void;
  onDone: () => void;
}

/** A boat in dots on its way over the globe, once. */
export function Boat({ map, route, onMove, onDone }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const told = useRef({ onMove, onDone });
  told.current = { onMove, onDone };

  useEffect(() => {
    const box = canvas.current;
    if (!box) return;
    let isFlying = true;
    // There, or stopped by someone who wants to look around.
    const land = () => {
      isFlying = false;
    };
    map.once("moveend", land);
    const stop = play(
      box,
      voyage(
        new Way(route),
        {
          project: (position) => map.project(position),
          getZoom: () => map.getZoom(),
          getCenter: () => map.getCenter(),
          isFlying: () => isFlying,
        },
        {
          show: (part) => {
            box.style.opacity = String(part);
          },
          onMove: (position) => told.current.onMove(position),
          onDone: () => told.current.onDone(),
        },
        Number(box.style.opacity),
      ),
    );
    return () => {
      map.off("moveend", land);
      stop();
    };
  }, [map, route]);

  return <canvas ref={canvas} className="globe-boat" />;
}
