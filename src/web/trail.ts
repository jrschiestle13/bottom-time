import { useLayoutEffect, useRef } from "react";
import { type NavigateOptions, useLocation, useSearch } from "wouter";
import { navigate } from "wouter/use-browser-location";
import { useLog } from "./log";

/**
 * Kept with every page in the browser's history. The browser says neither where someone came from nor how far back
 * that is, and this outlives reloading.
 */
interface Step {
  key: string;
  /** How many pages came before it here. */
  depth: number;
  /** Those pages, the last one last. */
  before: string[];
}

/** Further back than anyone needs to skip. */
const MOST_BEFORE = 30;

/** Given as `state` with a link or a change of the address, when the page stays where it was scrolled to. */
export const KEEP_SCROLL = "keep scroll";

/** With one slash in front, because a link to two of them would lead to another website. */
const here = () => window.location.pathname.replace(/^\/+/, "/") + window.location.search;
export const pathOf = (page: string) => page.replace(/[?#].*/, "");
export const paramsOf = (page: string) => new URLSearchParams(/\?([^#]*)/.exec(page)?.[1]);

function stepNow(): Step | undefined {
  const step: Partial<Step> | null = window.history.state;
  return Array.isArray(step?.before) ? (step as Step) : undefined;
}

const stepAfter = (last: Step | undefined): Step => ({
  key: crypto.randomUUID(),
  depth: last ? last.depth + 1 : 0,
  before: last ? [...last.before, here()].slice(-MOST_BEFORE) : [],
});

/** Changes the address, and keeps with it where that was opened from. */
export function move(
  navigate: (to: string, options?: NavigateOptions) => void,
  to: string,
  options?: NavigateOptions,
) {
  const isReplaced = options?.replace || to === here();
  const isSamePage = isReplaced && pathOf(to) === window.location.pathname;
  const keepsScroll = options?.state === KEEP_SCROLL || (options?.replace && isSamePage);
  const now = stepNow();
  navigate(to, {
    replace: isReplaced,
    state: isReplaced ? (now ?? stepAfter(now)) : stepAfter(now),
  });
  if (!keepsScroll) window.scrollTo(0, 0);
}

/** Whether these differ by no more than how large the map is, which loses nothing that was typed. */
export function isSameView(one: string, other: string) {
  const [a, b] = [one, other].map((page) => {
    const params = paramsOf(page);
    params.delete("map");
    return `${pathOf(page)}?${params}`;
  });
  return a === b;
}

/** The page that the one that going back leads to becomes, before anyone sees it. */
let arrival: { page: string; isAsItWas: boolean } | undefined;

/** The second tap of a double tap comes within this. */
const DOUBLE_MS = 400;
let lastPress = Number.NEGATIVE_INFINITY;

/** Whether a back button is pressed again so soon that it is a double tap, which may hit the one of the next page. */
export function isPressedAgain() {
  const now = performance.now();
  const isAgain = now - lastPress < DOUBLE_MS;
  if (!isAgain) lastPress = now;
  return isAgain;
}

/** Whether a page is of a dive or training that is no longer in the log. */
let isGone = (_page: string) => false;
const PAGES_OF_ALL = ["new", "place", "compare"];

export const isOnGlobe = (page: string) => pathOf(page) === "/";

interface TrailProps {
  /** Asks about what isn't saved. */
  mayLeave: () => boolean;
}

/**
 * Asks before the browser's own back and forward buttons lose what was typed, as links do. It has to come before
 * everything else that listens for those buttons.
 */
export function Trail({ mayLeave }: TrailProps) {
  const [path] = useLocation();
  const search = useSearch();
  const { dives, training, copyFrom } = useLog();
  isGone = (page) => {
    // A copy may only be too old to have it.
    if (!dives || copyFrom) return false;
    const [, kind, id = ""] = pathOf(page).split("/");
    if (kind === "training") {
      return id !== "" && id !== "new" && !training.some((one) => one.id === id);
    }
    const dive =
      kind === "dives" && id && !PAGES_OF_ALL.includes(id) ? id : paramsOf(page).get("dive");
    return dive !== null && !dives.some((one) => one.id === dive);
  };
  const shown = useRef({ page: here(), depth: 0 });
  const ask = useRef(mayLeave);
  ask.current = mayLeave;

  // biome-ignore lint/correctness/useExhaustiveDependencies: each new address is a new page
  useLayoutEffect(() => {
    if (!stepNow()) window.history.replaceState(stepAfter(undefined), "");
    shown.current = { page: here(), depth: stepNow()?.depth ?? 0 };
  }, [path, search]);

  useLayoutEffect(() => {
    let isReturning = false;
    const moved = (event: PopStateEvent) => {
      const away = shown.current.depth - (stepNow()?.depth ?? shown.current.depth);
      if (isReturning) {
        event.stopImmediatePropagation();
        // The button may have been pressed again meanwhile.
        if (away === 0) isReturning = false;
        else window.history.go(away);
        return;
      }
      const next = arrival;
      arrival = undefined;
      const becomes =
        next && !next.isAsItWas && pathOf(next.page) === pathOf(here()) ? next.page : here();
      if (away !== 0 && !isSameView(shown.current.page, becomes) && !ask.current()) {
        // The address has changed already, so it is changed back before the page hears of it.
        isReturning = true;
        event.stopImmediatePropagation();
        window.history.go(away);
        return;
      }
      if (isGone(here())) {
        const steps = away > 0 ? stepsTo(() => true) : -away;
        if (steps) {
          event.stopImmediatePropagation();
          isReturning = away < 0;
          window.history.go(-steps);
          return;
        }
        // Nothing before it is left either.
        const all = here().startsWith("/training") ? "/training" : "/dives";
        window.history.replaceState(window.history.state, "", all);
        return;
      }
      // Not by way of the router, which would ask again.
      if (becomes !== here()) move(navigate, becomes, { replace: true });
    };
    window.addEventListener("popstate", moved, true);
    return () => window.removeEventListener("popstate", moved, true);
  }, []);

  return null;
}

/** How many pages back the nearest one is that fits, if all those in between may be skipped. Those of what is gone always are. */
export function stepsTo(fits: (page: string) => boolean, maySkip = (_page: string) => true) {
  const before = stepNow()?.before ?? [];
  for (let steps = 1; steps <= before.length; steps++) {
    const page = before.at(-steps) ?? "";
    if (isGone(page)) continue;
    if (fits(page)) return steps;
    if (!maySkip(page)) return undefined;
  }
  return undefined;
}

/** To the first page there was. */
export const stepsToFirst = () => stepNow()?.before.length ?? 0;

const pageBefore = (steps: number) => stepNow()?.before.at(-steps);

/**
 * Leaves a page that nobody should come back to, such as a form that was saved. Goes `steps` back, or without a page
 * to go back to, puts `to` in its place. A page found at the same path becomes `to`, unless it is to stay `asItWas`.
 */
export function useReturn() {
  const [, open] = useLocation();
  return (steps: number | undefined, to: string, asItWas = false) => {
    if (!steps) return open(to, { replace: true });
    arrival = { page: to, isAsItWas: asItWas };
    window.history.go(-steps);
  };
}

/** Whether a page is about this dive, training or animal, and so is of no use once that is gone. */
const isAbout = (id: string) => (page: string) =>
  pathOf(page).split("/").includes(id) ||
  ["dive", "animal"].some((name) => paramsOf(page).get(name) === id);

/** How far back it is from something that was deleted. Without anything else before it, to the very first page. */
export const stepsPast = (id: string) => stepsTo((page) => !isAbout(id)(page)) ?? stepsToFirst();

const isForm = (page: string) => /\/(new|edit)$/.test(pathOf(page));

/** Where someone came from, leaving out forms and other pages about the same thing. */
export function origin(about?: string): { steps: number; page: string } | undefined {
  const isSame = about === undefined ? () => false : isAbout(about);
  const steps = stepsTo((page) => !isForm(page) && !isSame(page));
  const page = steps && pageBefore(steps);
  return page ? { steps, page } : undefined;
}

/** What is remembered of how a page was left, until the app is closed. By its place in the history, not its address. */
const left = new Map<string, Record<string, unknown>>();

export function remembered<T>(what: string) {
  const key = stepNow()?.key ?? "";
  return {
    get: () => left.get(key)?.[what] as T | undefined,
    set: (value: T | undefined) => left.set(key, { ...left.get(key), [what]: value }),
  };
}
