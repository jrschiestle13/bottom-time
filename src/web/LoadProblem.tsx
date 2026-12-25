import { type ReactNode, useEffect, useRef, useState } from "react";
import { useLog } from "./log";
import { useNewVersion } from "./version";

/** Goes under the heading of any page that shows saved dives. */
export function LoadProblem() {
  const { problem, isLoggedOut, reload } = useLog();
  // Said by the notice below.
  if (isLoggedOut) return null;
  return problem && <TryAgain problem={problem} retry={reload} next="h1" />;
}

const NEW_VERSION = "There is a new version of Bottom Time.";

/** At the foot of the screen on every page, so that it moves nothing while someone reads or types. */
export function LogNotice() {
  const { copyFrom, isLoggedOut, reload } = useLog();
  const { isOutdated, problem, update } = useNewVersion();
  const when = copyFrom?.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  if (isLoggedOut) {
    return (
      <Bar>
        <div role="alert" className="notice">
          <p>
            Your login has run out. {when && `This copy is from ${when}. `}Log in again, then come
            back here.
          </p>
          {/* In a window of its own, so that nothing is lost that isn't saved yet. */}
          <a href="/" target="_blank" rel="noreferrer" className="button">
            Log in again
          </a>
        </div>
      </Bar>
    );
  }
  if (!when) {
    const news = problem ?? NEW_VERSION;
    // There from the start, since a screen reader only speaks of what changes in it.
    const heard = (
      <p role="status" className="visually-hidden">
        {isOutdated && news}
      </p>
    );
    if (!isOutdated) return heard;
    return (
      <>
        {heard}
        <Bar>
          {/* The dive form and the import page ask first if something would be lost. */}
          <TryAgain problem={news} label="Reload" isSaidElsewhere retry={update} next="h1" />
        </Bar>
      </>
    );
  }
  return (
    <Bar>
      <TryAgain
        problem={`Can't reach the log. This copy is from ${when}.`}
        retry={reload}
        next=".log-notice a"
      />
    </Bar>
  );
}

/** Tells the browser how much it covers, so that whatever gets the focus is scrolled clear of it. */
function Bar({ children }: { children: ReactNode }) {
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const page = document.documentElement.style;
    const observer = new ResizeObserver(() => {
      page.scrollPaddingBottom = `calc(${bar.current?.offsetHeight ?? 0}px + var(--space-1))`;
    });
    if (bar.current) observer.observe(bar.current);
    return () => {
      observer.disconnect();
      page.scrollPaddingBottom = "";
    };
  }, []);
  return (
    <div ref={bar} className="log-notice">
      {children}
    </div>
  );
}

interface Props {
  problem: string;
  /** Resolves once it is known how it went. The problem stays until then. */
  retry: () => Promise<void>;
  /** A selector of what to go to once it has worked. */
  next: string;
  label?: string;
  /** Whether something else already says the problem to a screen reader. */
  isSaidElsewhere?: boolean;
}

/** Says what is wrong or new, and keeps whoever presses the button where they are. */
export function TryAgain({ problem, retry, next, label = "Try again", isSaidElsewhere }: Props) {
  const [trying, setTrying] = useState(false);
  const isTrying = useRef(false);
  useEffect(() => {
    isTrying.current = trying;
  });

  // If this goes while it is trying, the button that had the focus is gone. Mostly because it has worked.
  useEffect(
    () => () => {
      if (!isTrying.current || document.activeElement !== document.body) return;
      const target =
        document.querySelector<HTMLElement>(next) ?? document.querySelector<HTMLElement>("h1");
      if (!target) return;
      if (target.tabIndex < 0) target.tabIndex = -1;
      // The button may have been in the bar, far from the target. The page stays where it is.
      target.focus({ preventScroll: true });
    },
    [next],
  );

  return (
    <div role={isSaidElsewhere ? undefined : "alert"} className="notice">
      <p>{problem}</p>
      <button
        type="button"
        className="button"
        aria-disabled={trying}
        onClick={async () => {
          if (trying) return;
          setTrying(true);
          await retry();
          setTrying(false);
        }}
      >
        {trying ? "Trying…" : label}
      </button>
    </div>
  );
}
