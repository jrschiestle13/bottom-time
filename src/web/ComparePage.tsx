import { Fragment, useRef, useState } from "react";
import { Link, useSearchParams } from "wouter";
import { type Dive, FIELD_KEYS } from "../core/dive";
import { combine, likelyPairs, regroup, sameDay } from "../core/match";
import { type StoredDive, toDive } from "../core/source";
import { BackLink } from "./BackLink";
import "./ComparePage.css";
import { allFacts, originsOf } from "./facts";
import { LoadProblem } from "./LoadProblem";
import { messageOf, useLog } from "./log";
import { UnitsSwitch, useUnits } from "./units";

/** Two dives that may be one, side by side. One pair at a time, and nothing joins by itself. */
export function ComparePage() {
  const { dives, ...log } = useLog();
  const [params, setParams] = useSearchParams();
  const [turnedDown, setTurnedDown] = useState<string[]>([]);
  const [status, setStatus] = useState<{ text: string; id?: string }>();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const stored = dives?.map((dive) => dive.stored) ?? [];
  // Opened from a dive, this goes through every other dive of that day.
  const only = params.get("dive");
  const chosen = stored.find(({ id }) => id === only);
  const pairs = only
    ? chosen
      ? sameDay(chosen, stored)
          .filter(({ id }) => !turnedDown.includes(id))
          .map((other): [StoredDive, StoredDive] => [chosen, other])
      : []
    : likelyPairs(stored);
  const [pair] = pairs;

  const answer = async (work: () => Promise<{ text: string; id?: string }>) => {
    if (busy) return;
    setBusy(true);
    setFailure(undefined);
    try {
      setStatus(await work());
      heading.current?.focus();
      window.scrollTo(0, 0);
    } catch (error) {
      setFailure(messageOf(error));
    }
    setBusy(false);
  };

  return (
    <>
      <title>Same dive? · Bottom Time</title>
      <BackLink otherwise={["/dives", "All dives"]} />
      <h1 className="heading" ref={heading} tabIndex={-1}>
        Same dive?
      </h1>
      <LoadProblem />
      <div role="status">
        {status && (
          <p className="notice">
            {status.text}
            {status.id && (
              <Link href={`/dives/${status.id}`} className="button">
                Open it
              </Link>
            )}
          </p>
        )}
      </div>
      {!dives && !log.problem && (
        <div className="compare-line">
          <p>{INTRO}</p>
          <UnitsSwitch />
        </div>
      )}
      {dives && !pair && (
        <p className="notice">
          Nothing left to compare.
          <Link href="/dives" className="button button-main">
            Go to your dives
          </Link>
        </p>
      )}
      {pair && (
        <Pair
          key={pair.map(({ id }) => id).join()}
          pair={pair}
          left={pairs.length}
          busy={busy}
          failure={failure}
          onSame={(first, second) =>
            answer(async () => {
              await log.regroup(combine(first, second));
              // The dive this was opened from may be the one that is now part of the other.
              if (only) setParams({ dive: first.id }, { replace: true });
              return { text: "Now one dive. Its page can undo that.", id: first.id };
            })
          }
          onDifferent={(first, second) =>
            answer(async () => {
              await log.markDifferent(first, second);
              setTurnedDown([...turnedDown, first.id, second.id]);
              return { text: "Kept as two dives." };
            })
          }
        />
      )}
    </>
  );
}

const INTRO = "If it is one dive, the values in bold are shown and the rest is kept.";

type Answer = (first: StoredDive, second: StoredDive) => void;

function Pair({
  pair,
  left,
  busy,
  failure,
  onSame,
  onDifferent,
}: {
  pair: [StoredDive, StoredDive];
  left: number;
  busy: boolean;
  failure: string | undefined;
  onSame: Answer;
  onDifferent: Answer;
}) {
  const [units] = useUnits();
  // What was typed for the first one wins, so that is the one with more of it.
  const typed = ({ fields }: StoredDive) =>
    FIELD_KEYS.filter((key) => fields[key] !== undefined).length;
  const [first, second] = typed(pair[1]) > typed(pair[0]) ? [pair[1], pair[0]] : pair;
  const [together] = regroup(pair, combine(first, second), 1);

  const numberTanks = [first, second].some((dive) => (toDive(dive).tanks?.length ?? 0) > 1);
  const facts = (dive: Dive | undefined) => new Map(dive && allFacts(dive, units, numberTanks));
  const columns = [facts(toDive(first)), facts(toDive(second))];
  const result = facts(together && toDive(together));
  const labels = [...new Set([result, ...columns].flatMap((column) => [...column.keys()]))];
  const nameOf = ({ fields, sources }: StoredDive) =>
    originsOf({ fields, sources: sources.map(({ id }) => id) }, sources).join(", ");

  return (
    <>
      <div className="compare-line">
        <p>
          {left > 1 && `${left} pairs to go. `}
          {INTRO}
        </p>
        <UnitsSwitch />
      </div>
      <table className="compare">
        <thead>
          <tr>
            <td />
            <th scope="col">{nameOf(first)}</th>
            <th scope="col">{nameOf(second)}</th>
          </tr>
        </thead>
        <tbody>
          {labels.map((label) => {
            const value = result.get(label);
            const values = columns.map((column) => column.get(label));
            return (
              <Fragment key={label}>
                <tr>
                  <th scope="row">{label}</th>
                  {values.map((own, index) => (
                    // biome-ignore lint/suspicious/noArrayIndexKey: always the same two
                    <td key={index}>
                      {own === undefined ? (
                        <>
                          <span aria-hidden="true">–</span>
                          <span className="visually-hidden">Not recorded</span>
                        </>
                      ) : own === value ? (
                        <strong>{own}</strong>
                      ) : (
                        own
                      )}
                    </td>
                  ))}
                </tr>
                {value !== undefined && !values.includes(value) && (
                  <tr>
                    <th scope="row">Together</th>
                    <td colSpan={2}>
                      <strong>{value}</strong>
                    </td>
                  </tr>
                )}
              </Fragment>
            );
          })}
        </tbody>
      </table>
      {failure && (
        <p role="alert" className="compare-line compare-failure">
          {failure}
        </p>
      )}
      <div className="compare-actions">
        <button
          type="button"
          className="button button-main"
          aria-disabled={busy}
          onClick={() => onSame(first, second)}
        >
          Same dive
        </button>
        <button
          type="button"
          className="button"
          aria-disabled={busy}
          onClick={() => onDifferent(first, second)}
        >
          Different dives
        </button>
      </div>
    </>
  );
}
