import "./ThemeSwitch.css";
import { chooseTheme, useTheme } from "./theme";

/** A day dive in light, a night dive in dark: the sun sets, and the diver swims across and turns on a torch. */
export function ThemeSwitch() {
  const isDark = useTheme() === "dark";
  return (
    <button
      type="button"
      role="switch"
      className="theme-switch"
      aria-checked={isDark}
      aria-label="Dark mode"
      title={isDark ? "Night dive: switch to light" : "Day dive: switch to dark"}
      onClick={() => chooseTheme(isDark ? "light" : "dark")}
    >
      <svg viewBox="0 0 60 32" width="60" height="32" aria-hidden="true">
        <circle className="theme-sun" cx="46" cy="7.5" r="4" />
        <path className="theme-moon" d="M15 3a5 5 0 1 0 5 7 4.4 4.4 0 0 1-5-7z" />
        <path
          className="theme-water"
          d="M-20 15q5-3 10 0t10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0 10 0V33H-20z"
        />
        <path className="theme-rays" d="M41 17h4l-7 15h-6zM49 17h3l-1 15h-5z" />
        <g className="theme-diver">
          <g className="theme-turn">
            <path className="theme-beam" d="M22 25L42 17.8v14.4z" />
            <circle cx="17" cy="22.3" r="2.1" />
            <path d="M15 21.2q-3-1-5.5.3L5.5 23 1.5 21.5l1.3 2.3L1.5 27 6 24.6l4-.1q3 .8 5-.3l1.5 1.3H21.5v-1.2H17.5z" />
            <rect x="8.5" y="18.8" width="6" height="2.2" rx="1" />
          </g>
        </g>
      </svg>
    </button>
  );
}
