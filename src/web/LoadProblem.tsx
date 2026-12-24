import { useEffect, useRef, useState } from "react";
import { useLog } from "./log";

/** Goes under the heading of any page that shows saved dives. */
export function LoadProblem() {
  const { problem, isLoggedOut, reload } = useLog();
  // Said by the notice below.
  if (isLoggedOut) return null;
  return problem && <TryAgain problem={problem} retry={reload} next="h1" />;
}

/** At the foot of the screen on every page, so that it moves nothing while someone reads or types. */
export function LogNotice() {
  const { copyFrom, isLoggedOut, reload } = useLog();
  const when = copyFrom?.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  const copy = when && `This copy is from ${when}.`;
  if (isLoggedOut) {
    return (
      <div role="alert" className="notice log-notice">
        <p>Your login has run out. {copy} Log in again, then come back here.</p>
        {/* In a window of its own, so that nothing is lost that isn't saved yet. */}
        <a href="/" target="_blank" rel="noreferrer" className="button">
          Log in again
        </a>
      </div>
    );
  }
  if (!copy) return null;
  return (
    <div className="log-notice">
      <TryAgain problem={`Can't reach the log. ${copy}`} retry={reload} next="h1" />
    </div>
  );
}

interface Props {
  problem: string;
  /** Resolves once it is known how it went. The problem stays until then. */
  retry: () => Promise<void>;
  /** A selector of what to go to once it has worked. */
  next: string;
}

/** Says what couldn't be loaded, and keeps whoever presses the button where they are. */
export function TryAgain({ problem, retry, next }: Props) {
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
      target.focus();
    },
    [next],
  );

  return (
    <div role="alert" className="notice">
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
        {trying ? "Trying…" : "Try again"}
      </button>
    </div>
  );
}
