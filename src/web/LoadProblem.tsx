import { useEffect, useRef, useState } from "react";
import { useLog } from "./log";

/** Goes under the heading of any page that shows saved dives. */
export function LoadProblem() {
  const { problem, isLoggedOut, reload } = useLog();
  if (isLoggedOut) {
    return (
      <div role="alert" className="notice">
        <p>{problem}</p>
        <button type="button" className="button" onClick={() => window.location.reload()}>
          Log in again
        </button>
      </div>
    );
  }
  return problem && <TryAgain problem={problem} retry={reload} next="h1" />;
}

/** Above every page while it shows the copy on this device. */
export function OfflineNotice() {
  const { copyFrom, reload } = useLog();
  if (!copyFrom) return null;
  const when = copyFrom.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" });
  return (
    <TryAgain
      problem={`You're offline. This is your log as of ${when}. Nothing can be saved until you're back online.`}
      retry={reload}
      next="h1"
    />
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
      <p>{trying ? "Trying again…" : problem}</p>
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
        Try again
      </button>
    </div>
  );
}
