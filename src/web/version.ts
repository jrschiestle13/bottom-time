import { useEffect, useState } from "react";

/** Between two questions, in milliseconds. */
const OFTEN = 60_000;
const SELDOM = 30 * 60_000;

/** Which version this page is. The build writes it down, so there is none in `npm run dev`. */
const ownVersion = () => document.querySelector<HTMLMetaElement>('meta[name="version"]')?.content;

/** Whether a newer version is online than the one this page was opened with, which it keeps until it is reloaded. */
export function useNewVersion(): boolean {
  const [isOutdated, setIsOutdated] = useState(false);
  useEffect(() => {
    const own = ownVersion();
    if (!own || isOutdated) return;
    let asked = Date.now();
    const ask = async () => {
      if (document.visibilityState !== "visible" || Date.now() - asked < OFTEN) return;
      asked = Date.now();
      try {
        const response = await fetch("/version.txt", { cache: "no-store" });
        const latest = (await response.text()).trim();
        // Anything else is a login page or an error.
        if (response.ok && /^[0-9a-f]{16}$/.test(latest) && latest !== own) setIsOutdated(true);
      } catch {
        // No connection. There is always a next time.
      }
    };
    const timer = setInterval(ask, SELDOM);
    document.addEventListener("visibilitychange", ask);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
    };
  }, [isOutdated]);
  return isOutdated;
}
