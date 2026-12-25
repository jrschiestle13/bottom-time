import { useEffect, useRef, useState } from "react";
import {
  ALL_TRAITS,
  filledIn,
  isLikely,
  neighboursOf,
  onlyTrait,
  type Trait,
} from "../core/around";
import { formatDate } from "../core/dates";
import { countDives, type Dive } from "../core/dive";
import "./Around.css";
import { allFacts, purposeOf } from "./facts";
import { messageOf, useClearOnceBack, useLog } from "./log";
import { useUnits } from "./units";

/** The page of a dive, asking whether these are the same for the dives around it. */
export const askAround = (id: string, traits: readonly Trait[]) =>
  `/dives/${id}?same=${traits.join()}`;

export const traitsIn = (search: string): Trait[] => {
  const names = new URLSearchParams(search).get("same")?.split(",") ?? [];
  return ALL_TRAITS.filter((trait) => names.includes(trait));
};

interface Props {
  dive: Dive;
  traits: Trait[];
  /** With what was done, if anything. */
  onClose: (done?: string) => void;
}

/** Asks whether what one dive has goes for the others of its trip too. */
export function Around({ dive, traits, onClose }: Props) {
  const { dives = [], update } = useLog();
  const [units] = useUnits();
  /** Only what was ticked or unticked by hand. */
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string>();
  useClearOnceBack(setFailure);
  const heading = useRef<HTMLHeadingElement>(null);
  /** The page may be left while the rest is still being filled in. */
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    heading.current?.focus({ preventScroll: true });
    return () => {
      isHere.current = false;
    };
  }, []);

  const all = neighboursOf(dive, dives, traits);
  const offered = traits.filter((trait) => all.some((one) => one.traits.includes(trait)));
  const chosen = offered.filter((trait) => picked[trait] ?? true);
  const rows = all
    .map((one) => ({ ...one, gets: one.traits.filter((trait) => chosen.includes(trait)) }))
    .filter(({ gets }) => gets.length > 0);
  const ticked = rows.filter((one) => picked[one.dive.id] ?? isLikely(one, one.gets));

  /** Such as "Weight" and "6 kg". */
  const factOf = (trait: Trait) => allFacts(onlyTrait(dive, trait), units, false)[0] ?? ["", ""];
  const nameOf = (trait: Trait, isFun: boolean) =>
    trait !== "purpose"
      ? factOf(trait)[0]
      : `${purposeOf(dive)}${isFun ? " instead of Fun, as the import has it" : ""}`;

  const fill = async () => {
    if (busy || ticked.length === 0) return;
    setBusy(true);
    setFailure(undefined);
    let done = 0;
    try {
      for (const { dive: other, gets } of ticked) {
        await update(other, filledIn(other, dive, gets));
        done++;
      }
      if (isHere.current) onClose(`Filled in ${countDives(done)}.`);
    } catch (error) {
      const before = done > 0 ? `Filled in ${done} of ${countDives(ticked.length)}. ` : "";
      setFailure(before + messageOf(error));
      setBusy(false);
    }
  };

  const tick = (key: string, value: boolean) => setPicked((now) => ({ ...now, [key]: value }));

  if (all.length === 0) return null;
  return (
    <section className="around" aria-labelledby="around">
      <h2 id="around" ref={heading} tabIndex={-1}>
        The same for the dives around it?
      </h2>
      <p>
        These are close by, within three days, and don't have it yet. Nothing you typed for them
        changes.
      </p>
      <fieldset>
        <legend>What to fill in</legend>
        {offered.map((trait) => (
          <label key={trait}>
            <input
              type="checkbox"
              checked={chosen.includes(trait)}
              onChange={(event) => tick(trait, event.target.checked)}
            />
            {trait === "purpose" ? purposeOf(dive) : factOf(trait).join(": ")}
          </label>
        ))}
      </fieldset>
      <fieldset>
        <legend>For which dives</legend>
        {rows.some((one) => !isLikely(one, one.gets)) && (
          <p>Tick the others yourself if it's the same there.</p>
        )}
        {rows.map(({ dive: other, gets, isFun }) => (
          <label key={other.id}>
            <input
              type="checkbox"
              checked={ticked.some(({ dive: { id } }) => id === other.id)}
              onChange={(event) => tick(other.id, event.target.checked)}
            />
            <span>
              {[
                other.siteName ?? "Site not recorded",
                other.date && formatDate(other.date),
                other.entryTime,
              ]
                .filter(Boolean)
                .join(", ")}
              <br />
              <span className="around-gets">
                {gets.map((trait) => nameOf(trait, isFun)).join(", ")}
              </span>
            </span>
          </label>
        ))}
        {rows.length === 0 && <p>Tick something to fill in first.</p>}
      </fieldset>
      <div className="dive-buttons">
        <button
          type="button"
          className="button"
          aria-disabled={busy || ticked.length === 0}
          onClick={fill}
        >
          {busy ? "Filling in" : `Fill in ${countDives(ticked.length)}`}
        </button>
        <button type="button" className="button" onClick={() => !busy && onClose()}>
          Not now
        </button>
      </div>
      {failure && <p role="alert">{failure}</p>}
    </section>
  );
}
