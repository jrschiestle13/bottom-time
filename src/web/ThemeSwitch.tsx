import { type PointerEvent, useRef } from "react";
import "./ThemeSwitch.css";
import { chooseTheme, useTheme } from "./theme";

/** How far the knob goes, in the units of the drawing. */
const WAY = 36;
/** From this many pixels on, the knob comes along. */
const SLIDE = 5;
/** A finger that never went further, in pixels, only meant to press. */
const UNSTEADY = 12;

/** A day dive in light, a night dive in dark. The knob is the sun and then the moon, and the diver has a torch at night. */
export function ThemeSwitch() {
  const isDark = useTheme() === "dark";
  const knob = useRef<SVGGElement>(null);
  const from = useRef<number>(undefined);
  const hasSlid = useRef(false);
  const furthest = useRef(0);

  /** Keeps the knob under the finger, and returns how far it is from where it was. */
  const follow = ({ clientX }: PointerEvent): number => {
    const group = knob.current;
    const width = group?.ownerSVGElement?.clientWidth;
    if (!group || from.current === undefined) return 0;
    const moved = clientX - from.current;
    furthest.current = Math.max(furthest.current, Math.abs(moved));
    if (furthest.current >= SLIDE) hasSlid.current = true;
    if (!hasSlid.current) return 0;
    const start = isDark ? WAY : 0;
    const now = Math.min(WAY, Math.max(0, start + (moved * 78) / (width || 78)));
    group.style.transition = "none";
    group.style.transform = `translateX(${now}px)`;
    return Math.abs(now - start);
  };
  /** From here the knob goes to its side by itself. */
  const letGo = () => {
    from.current = undefined;
    knob.current?.removeAttribute("style");
  };

  return (
    <button
      type="button"
      role="switch"
      className="theme-switch"
      aria-checked={isDark}
      aria-label="Dark mode"
      title={isDark ? "Night dive: switch to light" : "Day dive: switch to dark"}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        from.current = event.clientX;
        hasSlid.current = false;
        furthest.current = 0;
      }}
      onPointerMove={follow}
      onPointerUp={(event) => {
        // Another button, or a drag that began elsewhere.
        if (from.current === undefined) return;
        const isFar = follow(event) > WAY / 3;
        letGo();
        // Without a slide, the click does it.
        const isPress = hasSlid.current && furthest.current <= UNSTEADY;
        if (isFar || isPress) chooseTheme(isDark ? "light" : "dark");
      }}
      onPointerCancel={letGo}
      // Selected along with the text around it, it would be dragged away instead.
      onDragStart={(event) => event.preventDefault()}
      onClick={({ detail }) => {
        // The end of a slide with the mouse is a click too. One from the keyboard has no detail.
        if (!hasSlid.current || detail === 0) chooseTheme(isDark ? "light" : "dark");
      }}
    >
      <svg viewBox="0 0 78 42" aria-hidden="true">
        <path className="theme-stars" d="M14 8h1.5v1.5H14zM26 5h1.5v1.5H26zM35 10h1.5v1.5H35z" />
        <path
          className="theme-water"
          d="M-20 17q5-3 10 0t10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0V43H-20z"
        />
        <g className="theme-diver">
          <g className="theme-turn">
            <path className="theme-beam" d="M22 25L42 17v16z" />
            <circle cx="17" cy="22.3" r="2.1" />
            <path d="M15 21.2q-3-1-5.5.3L5.5 23 1.5 21.5l1.3 2.3L1.5 27 6 24.6l4-.1q3 .8 5-.3l1.5 1.3H21.5v-1.2H17.5z" />
            <rect x="8.5" y="18.8" width="6" height="2.2" rx="1" />
          </g>
        </g>
        <g ref={knob} className="theme-knob">
          <circle className="theme-disc" cx="21" cy="21" r="16" />
          <path
            className="theme-craters"
            d="M12 17a4 4 0 1 0 8 0 4 4 0 1 0-8 0M22 27a3 3 0 1 0 6 0 3 3 0 1 0-6 0M25 15a2 2 0 1 0 4 0 2 2 0 1 0-4 0"
          />
        </g>
      </svg>
    </button>
  );
}
