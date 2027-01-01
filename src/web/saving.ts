import { useEffect, useRef, useState } from "react";
import { Unreachable } from "./api";
import { messageOf, useClearOnceBack } from "./log";

/** How a form saves and deletes, and says what went wrong. */
export function useSaving(setUnsaved: (question: string | undefined) => void) {
  const [problem, setProblem] = useState<string>();
  useClearOnceBack(setProblem);
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);
  const problemLine = useRef<HTMLParagraphElement>(null);
  const running = useRef(false);
  const shown = useRef(true);

  useEffect(() => {
    shown.current = true;
    return () => {
      shown.current = false;
      // However the form is left, including with the browser's back button.
      setUnsaved(undefined);
    };
  }, [setUnsaved]);

  // Enter in a field saves too, far from where a problem is said. A marked field says more itself.
  useEffect(() => {
    if (problem && !form.current?.querySelector('[aria-invalid="true"]')) {
      problemLine.current?.scrollIntoView({ block: "nearest" });
    }
  }, [problem]);

  // Take the reader to the first mistake, once it is on the page.
  const [refusals, setRefusals] = useState(0);
  useEffect(() => {
    if (!refusals) return;
    const mistake = form.current?.querySelector<HTMLElement>('[aria-invalid="true"]');
    mistake?.focus();
    // It may have the focus already, which scrolls nothing.
    // With its label, and what is wrong with it below.
    (mistake?.closest(".field") ?? mistake)?.scrollIntoView({ block: "nearest" });
  }, [refusals]);

  /** Says that there are mistakes, once their fields are marked. */
  const refuse = () => {
    setRefusals((count) => count + 1);
    setProblem("Not saved yet. Fix the marked fields.");
  };

  /** `work` resolves to what comes next, which is skipped if the page was left in the meantime. */
  const attempt = async (what: "saved" | "deleted", work: () => Promise<() => void>) => {
    // Enter in a text field can come again before the buttons are switched off.
    if (running.current) return;
    running.current = true;
    setBusy(true);
    setProblem(undefined);
    try {
      const next = await work();
      if (!shown.current) return;
      setUnsaved(undefined);
      next();
    } catch (error) {
      setProblem(
        error instanceof Unreachable
          ? // It may have arrived, with only the answer lost.
            `Can't reach the log, so this may not be ${what} yet. Check your connection.`
          : `Not ${what} yet. ${messageOf(error)}`,
      );
      setBusy(false);
      running.current = false;
    }
  };

  return { form, problem, problemLine, busy, refuse, attempt };
}
