import { useEffect, useRef, useState } from "react";
import { ALL_TRAITS, filledIn, offersOf, onlyTrait, type Trait } from "../core/around";
import { countDives, type Dive } from "../core/dive";
import type { UnitSystem } from "../core/units";
import "./Around.css";
import { ApiError } from "./api";
import type { PageProps } from "./DiveForm";
import { allFacts, purposeOf, titleOf } from "./facts";
import { messageOf, useClearOnceBack, useLog } from "./log";
import { useUnits } from "./units";

/** The page of a dive, asking whether these are the same for the dives around it. */
export const askAround = (id: string, traits: readonly Trait[]) =>
  `/dives/${id}?same=${traits.join()}`;

export const traitsIn = (search: string): Trait[] => {
  const names = new URLSearchParams(search).get("same")?.split(",") ?? [];
  return ALL_TRAITS.filter((trait) => names.includes(trait));
};

interface Props extends PageProps {
  dive: Dive;
  traits: Trait[];
  /** With what was done, if anything. */
  onClose: (done?: string) => void;
}

/** Asks whether what one dive has goes for the others of its trip too. */
export function Around({ dive, traits, setUnsaved, onClose }: Props) {
  const { dives = [], update } = useLog();
  const [units] = useUnits();
  /** Only what was ticked or unticked by hand, by field and dive. */
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  /** The log as it was when saving began, so that the list doesn't shrink and move meanwhile. */
  const [saving, setSaving] = useState<Dive[]>();
  const busy = saving !== undefined;
  const [failure, setFailure] = useState<string>();
  useClearOnceBack(setFailure);
  /** Also those of an earlier try that stopped halfway. */
  const done = useRef(new Set<string>());
  const heading = useRef<HTMLHeadingElement>(null);
  /** Leaving the page stops the rest, since nobody would see it fail. */
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    heading.current?.focus({ preventScroll: true });
    // Going back to this page after saving scrolls it to where it was, which the browser does just before this.
    const frame = requestAnimationFrame(() =>
      heading.current?.scrollIntoView({ block: "nearest" }),
    );
    return () => {
      cancelAnimationFrame(frame);
      isHere.current = false;
      setUnsaved(undefined);
    };
  }, [setUnsaved]);

  const keyOf = (trait: Trait, other: Dive) => `${trait} ${other.id}`;
  const offers = offersOf(dive, saving ?? dives, traits).map((offer) => ({
    ...offer,
    dives: offer.dives.map((one) => ({
      ...one,
      isTicked: picked[keyOf(offer.trait, one.dive)] ?? one.isLikely,
    })),
  }));
  /** What each dive gets. */
  const plan = new Map<Dive, Trait[]>();
  for (const { trait, dives: some } of offers) {
    for (const one of some) {
      if (one.isTicked) plan.set(one.dive, [...(plan.get(one.dive) ?? []), trait]);
    }
  }

  const tick = (trait: Trait, some: Dive[], isTicked: boolean) => {
    const entries = some.map((other) => [keyOf(trait, other), isTicked]);
    setPicked((now) => ({ ...now, ...Object.fromEntries(entries) }));
  };

  const fill = async () => {
    if (busy || plan.size === 0) return;
    setSaving(dives);
    setUnsaved("Leave while dives are being filled in? Those not reached yet stay as they are.");
    setFailure(undefined);
    const all = new Set([...done.current, ...[...plan.keys()].map(({ id }) => id)]).size;
    let current = "";
    try {
      for (const [other, gets] of plan) {
        if (!isHere.current) return;
        current = titleOf(other);
        await update(other, filledIn(other, dive, gets));
        done.current.add(other.id);
      }
      // The page that is open by now may have something unsaved of its own.
      if (!isHere.current) return;
      setUnsaved(undefined);
      onClose(`Filled in ${countDives(all)}.`);
    } catch (error) {
      if (!isHere.current) return;
      setUnsaved(undefined);
      const { size } = done.current;
      setFailure(
        `${size > 0 ? `Filled in ${size} of ${countDives(all)}. ` : ""}${reasonOf(error, current, all > size + 1)}`,
      );
      setSaving(undefined);
    }
  };

  // What was lacking may have been filled in elsewhere, but why saving failed still has to be said.
  const isAnyLeft = offers.length > 0;
  if (!isAnyLeft && !failure) return null;
  return (
    <section className="around" aria-labelledby="around">
      <h2 id="around" ref={heading} tabIndex={-1}>
        {isAnyLeft ? "The same for the dives around it?" : "The dives around it"}
      </h2>
      {isAnyLeft && (
        <p>
          Dives close by, up to three days before or after, lack some of this. Nothing you typed for
          them changes.
        </p>
      )}
      <ul className="plain-list around-offers">
        {offers.map(({ trait, dives: some }) => {
          const ticked = some.filter(({ isTicked }) => isTicked);
          const likely = some.filter(({ isLikely }) => isLikely);
          const name = factOf(dive, trait, units);
          return (
            <li key={trait}>
              <label>
                <input
                  type="checkbox"
                  checked={ticked.length > 0}
                  ref={(box) => {
                    if (box) box.indeterminate = ticked.length > 0 && ticked.length < some.length;
                  }}
                  disabled={busy}
                  onChange={() =>
                    ticked.length > 0
                      ? tick(
                          trait,
                          ticked.map((one) => one.dive),
                          false,
                        )
                      : tick(
                          trait,
                          (likely.length > 0 ? likely : some).map((one) => one.dive),
                          true,
                        )
                  }
                />
                {name}
              </label>
              <details open={offers.length === 1 || undefined}>
                <summary aria-label={`${name}, ${ticked.length} of ${countDives(some.length)}`}>
                  {ticked.length} of {countDives(some.length)}
                </summary>
                {some.map((one) => (
                  <label key={one.dive.id}>
                    <input
                      type="checkbox"
                      checked={one.isTicked}
                      disabled={busy}
                      onChange={(event) => tick(trait, [one.dive], event.target.checked)}
                    />
                    <span>
                      {titleOf(one.dive)}
                      {one.isFun && <span className="around-now">Fun, says its import</span>}
                    </span>
                  </label>
                ))}
              </details>
            </li>
          );
        })}
      </ul>
      {failure && <p role="alert">{failure}</p>}
      <div className="dive-buttons">
        <button
          type="button"
          className="button"
          aria-disabled={isAnyLeft && (busy || plan.size === 0)}
          onClick={isAnyLeft ? fill : () => onClose()}
        >
          {/* One button for both, so that the keyboard focus stays on it. */}
          {!isAnyLeft
            ? "Close"
            : busy
              ? "Filling in"
              : plan.size > 0
                ? `Fill in ${countDives(plan.size)}`
                : "Fill in"}
        </button>
        {isAnyLeft && (
          <button
            type="button"
            className="button"
            aria-disabled={busy}
            onClick={() => !busy && onClose()}
          >
            Not now
          </button>
        )}
      </div>
    </section>
  );
}

/** In words that don't sound as if they were about the dive this page is of. */
function reasonOf(error: unknown, title: string, isMoreLeft: boolean) {
  const status = error instanceof ApiError ? error.status : undefined;
  if (status === 409) return `${title}, was changed somewhere else. Look again and try once more.`;
  if (status === 404) {
    return `${title}, was deleted somewhere else.${isMoreLeft ? " Try again for the rest." : ""}`;
  }
  return messageOf(error);
}

/** Such as "Weight: 6 kg". */
function factOf(dive: Dive, trait: Trait, units: UnitSystem) {
  if (trait === "purpose") return purposeOf(dive);
  if (trait === "country") return `Country: ${dive.country}`;
  return allFacts(onlyTrait(dive, trait), units, false)[0]?.join(": ");
}
