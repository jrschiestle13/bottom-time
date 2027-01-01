import { useSyncExternalStore } from "react";

type Theme = "light" | "dark";

/** What was chosen in the app, on this device only. Nothing while it follows the device. `index.html` reads it too. */
const KEY = "theme";
const DARK = "(prefers-color-scheme: dark)";

const listeners = new Set<() => void>();

const ofDevice = (): Theme => (matchMedia(DARK).matches ? "dark" : "light");

/** The theme on screen. `index.html` sets it before anything is drawn, so that the other one never flashes by. */
export const currentTheme = (): Theme =>
  document.documentElement.dataset.theme === "dark" ? "dark" : "light";

/** Calls back after each change, when the new colours are in place. Returns what stops it. */
export function onThemeChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function show() {
  const chosen = localStorage.getItem(KEY);
  const theme = chosen ? (chosen === "dark" ? "dark" : "light") : ofDevice();
  // The device may change while something else is chosen, and other things are stored too.
  if (theme === document.documentElement.dataset.theme) return;
  document.documentElement.dataset.theme = theme;
  // The browser's own bar. There is one for each theme, and only one may count.
  for (const bar of document.querySelectorAll<HTMLMetaElement>("meta[name=theme-color]")) {
    bar.media = bar.dataset.for === theme ? "all" : "not all";
  }
  for (const listener of listeners) listener();
}

/** Choosing what the device has anyway makes the app follow the device again. */
export function chooseTheme(theme: Theme) {
  if (theme === ofDevice()) localStorage.removeItem(KEY);
  else localStorage.setItem(KEY, theme);
  show();
}

/** Keeps up with the device, and with a choice made in another tab. */
export function followTheme() {
  matchMedia(DARK).addEventListener("change", show);
  window.addEventListener("storage", show);
  show();
}

export const useTheme = () => useSyncExternalStore(onThemeChange, currentTheme);
