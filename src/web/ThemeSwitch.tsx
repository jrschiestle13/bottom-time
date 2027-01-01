import { type PointerEvent, useRef } from "react";
import "./ThemeSwitch.css";
import { chooseTheme, useTheme } from "./theme";

/** How far a finger or the mouse moves, in pixels, before it slides the switch. */
const SLIDE = 8;

/** A day dive in light, a night dive in dark. The knob is the sun and then the moon, and the diver has a torch at night. */
export function ThemeSwitch() {
  const isDark = useTheme() === "dark";
  const from = useRef<number>(undefined);
  const hasSlid = useRef(false);

  const slide = ({ clientX }: PointerEvent) => {
    if (from.current === undefined || Math.abs(clientX - from.current) < SLIDE) return;
    chooseTheme(clientX > from.current ? "dark" : "light");
    from.current = undefined;
    hasSlid.current = true;
  };
  const letGo = () => {
    from.current = undefined;
  };

  return (
    <button
      type="button"
      role="switch"
      className="theme-switch"
      aria-checked={isDark}
      aria-label="Dark mode"
      title={isDark ? "Night dive: switch to light" : "Day dive: switch to dark"}
      onPointerDown={({ clientX }) => {
        from.current = clientX;
        hasSlid.current = false;
      }}
      onPointerMove={slide}
      onPointerUp={letGo}
      onPointerLeave={letGo}
      onPointerCancel={letGo}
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
        <g className="theme-knob">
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
