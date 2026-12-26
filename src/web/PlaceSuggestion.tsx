import { useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { countDives } from "../core/dive";
import {
  accept,
  keepApart,
  type PlaceGroup,
  type PlaceSuggestion as Suggestion,
  suggestionsOf,
} from "../core/place-groups";
import { type Part, positionOf } from "../core/places";
import { formatFar } from "../core/units";
import { messageOf, useClearOnceBack, useLog } from "./log";
import "./PlaceSuggestion.css";
import { useUnits } from "./units";

export const nameOfPart = ({ name, dives }: Part) =>
  name ?? (dives.some(positionOf) ? "Unnamed place" : "Place not recorded");

/**
 * Asks whether dives belong to a place that has a name of the diver's own, one question at a time. Of all dives, or
 * only of those with these ids.
 */
export function PlaceSuggestion({ of }: { of?: string[] }) {
  const { dives, groups, saveGroups } = useLog();
  const [units] = useUnits();
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string>();
  const [failure, setFailure] = useState<string>();
  useClearOnceBack(setFailure);
  const status = useRef<HTMLParagraphElement>(null);
  const all = useMemo(() => suggestionsOf(dives ?? [], groups), [dives, groups]);
  const next = all.find(({ part }) => !of || part.dives.some(({ id }) => of.includes(id)));

  const answer = async (to: PlaceGroup[], message: string) => {
    if (busy) return;
    setBusy(true);
    setFailure(undefined);
    try {
      await saveGroups(to);
      flushSync(() => setDone(message));
      // The buttons are gone, or are about something else now.
      status.current?.focus({ preventScroll: true });
    } catch (error) {
      setFailure(messageOf(error));
    }
    setBusy(false);
  };

  if (!next && !done) return null;
  return (
    <section className="place-suggestion" aria-label="Places that may belong together">
      {done && (
        <p role="status" ref={status} tabIndex={-1}>
          {done}
        </p>
      )}
      {next && (
        <>
          <p>{questionOf(next, (km) => formatFar(km, units))}</p>
          {failure && <p role="alert">{failure}</p>}
          <div className="place-suggestion-buttons">
            <button
              type="button"
              className="button"
              aria-disabled={busy}
              onClick={() => answer(accept(groups, next), `Added to ${next.group.name}.`)}
            >
              Add to {next.group.name}
            </button>
            <button
              type="button"
              className="button"
              aria-disabled={busy}
              onClick={() => answer(keepApart(groups, next), `Kept apart from ${next.group.name}.`)}
            >
              Keep apart
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function questionOf({ group, part, why, km }: Suggestion, far: (km: number) => string) {
  const isOne = part.dives.length === 1;
  const count = countDives(part.dives.length);
  const what = part.name ? `${part.name} (${count})` : `${count} without a place`;
  const is = part.name || isOne ? "is" : "are";
  const reason = {
    near: `${far(km)} from ${group.name}`,
    name: "called the same as a place that you named",
    days: `from the same days as ${group.name}`,
  }[why];
  return `${what} ${is} ${reason}. List ${is === "is" ? "it" : "them"} there?`;
}
