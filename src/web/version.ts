import { useCallback, useEffect, useRef, useState } from "react";

/** Between two questions, in milliseconds. */
const OFTEN = 60_000;
const SELDOM = 30 * 60_000;

/** Which version this page is. The build writes it down, so there is none in `npm run dev`. */
const ownVersion = () => document.querySelector<HTMLMetaElement>('meta[name="version"]')?.content;

/** Whether another version is online than this page. Undefined without an answer, such as offline or at a login. */
async function isOtherOnline(): Promise<boolean | undefined> {
  try {
    const response = await fetch("/version.txt", { cache: "no-store" });
    const latest = (await response.text()).trim();
    return response.ok && /^[0-9a-f]{16}$/.test(latest) ? latest !== ownVersion() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether a newer version is online than the one this page was opened with, which it keeps until it is reloaded.
 * Also right after opening, because a browser can bring back an old page without asking for it.
 */
export function useNewVersion() {
  const [isOutdated, setIsOutdated] = useState(false);
  const asked = useRef(Number.NEGATIVE_INFINITY);
  useEffect(() => {
    if (!ownVersion()) return;
    const ask = async () => {
      if (document.visibilityState !== "visible" || Date.now() - asked.current < OFTEN) return;
      asked.current = Date.now();
      setIsOutdated((await isOtherOnline()) ?? false);
    };
    ask();
    const hide = () => setIsOutdated(false);
    const timer = setInterval(ask, SELDOM);
    document.addEventListener("visibilitychange", ask);
    window.addEventListener("offline", hide);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
      window.removeEventListener("offline", hide);
    };
  }, []);
  /** Only if it can be reached, or the page would be lost. */
  const update = useCallback(async () => {
    const isOther = await isOtherOnline();
    if (isOther) window.location.reload();
    else setIsOutdated(false);
  }, []);
  return { isOutdated, update };
}
