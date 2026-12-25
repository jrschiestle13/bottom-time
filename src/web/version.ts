import { useCallback, useEffect, useRef, useState } from "react";

/** Between two questions, in milliseconds. */
const OFTEN = 60_000;
const SELDOM = 30 * 60_000;
/** How long to wait for an answer. A connection can be there and still bring nothing. */
const PATIENCE = 10_000;

/** Which version this page is. The build writes it down, so there is none in `npm run dev`. */
const ownVersion = () => document.querySelector<HTMLMetaElement>('meta[name="version"]')?.content;

/** Whether another version is online than this page. Undefined without an answer, such as offline or at a login. */
async function isOtherOnline(): Promise<boolean | undefined> {
  try {
    const response = await fetch("/version.txt", {
      cache: "no-store",
      signal: AbortSignal.timeout(PATIENCE),
    });
    const latest = (await response.text()).trim();
    return response.ok && /^[0-9a-f]{16}$/.test(latest) ? latest !== ownVersion() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Whether a newer version is online than the one this page was opened with, which it keeps until it is reloaded.
 * Also right after opening, because a browser can bring back an old page without asking for it. `mayLeave` asks first if
 * reloading would lose something.
 */
export function useNewVersion(mayLeave: () => boolean) {
  const [isOutdated, setIsOutdated] = useState(false);
  /** Why it couldn't be reloaded. */
  const [problem, setProblem] = useState<string>();
  const asked = useRef(Number.NEGATIVE_INFINITY);
  /** Counts the questions, since an older one can be answered last. */
  const questions = useRef(0);
  useEffect(() => {
    if (!ownVersion()) return;
    const ask = async () => {
      if (document.visibilityState !== "visible" || Date.now() - asked.current < OFTEN) return;
      asked.current = Date.now();
      const question = ++questions.current;
      const isOther = await isOtherOnline();
      if (question !== questions.current) return;
      setIsOutdated(isOther ?? false);
      setProblem(undefined);
    };
    ask();
    const hide = () => {
      setIsOutdated(false);
      setProblem(undefined);
    };
    const askNow = () => {
      asked.current = Number.NEGATIVE_INFINITY;
      ask();
    };
    const timer = setInterval(ask, SELDOM);
    document.addEventListener("visibilitychange", ask);
    window.addEventListener("offline", hide);
    window.addEventListener("online", askNow);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", ask);
      window.removeEventListener("offline", hide);
      window.removeEventListener("online", askNow);
    };
  }, []);
  /** Only if it can be reached, or the page would be lost. */
  const update = useCallback(async () => {
    const question = ++questions.current;
    // So that a screen reader hears it again if it can't be had again.
    setProblem(undefined);
    const isOther = await isOtherOnline();
    if (isOther && mayLeave()) window.location.reload();
    if (question !== questions.current) return;
    setProblem(isOther === undefined ? "Can't get the new version right now." : undefined);
    if (isOther === false) setIsOutdated(false);
  }, [mayLeave]);
  return { isOutdated, problem, update };
}
