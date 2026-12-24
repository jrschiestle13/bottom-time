import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import type { Dive } from "../core/dive";
import { sameDay, separate } from "../core/match";
import type { Combined } from "../core/source";
import { KINDS } from "./facts";
import { messageOf, useLog } from "./log";
import "./Origins.css";
import { Section } from "./Section";

/** Where a dive's values came from, and the way to join it with another one or take it apart. */
export function Origins({ dive }: { dive: Dive }) {
  const { dives = [], regroup } = useLog();
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  /** The dive that was just taken out of this one. */
  const [apart, setApart] = useState<string>();
  const status = useRef<HTMLParagraphElement>(null);
  // The button that was pressed is gone, and keyboard focus with it.
  useEffect(() => {
    if (apart) status.current?.focus();
  }, [apart]);
  const { sources, fields } = dive.stored;
  const { combined = [] } = fields;

  const nameOf = (ids: string[]) =>
    sources
      .filter(({ id }) => ids.includes(id))
      .map(({ kind }) => KINDS[kind])
      .join(", ") || "Added by hand";
  const own = sources
    .map(({ id }) => id)
    .filter((id) => !combined.some((part) => part.sources.includes(id)));
  const others = sameDay(
    dive.stored,
    dives.map(({ stored }) => stored),
  );
  if (sources.length === 0 && combined.length === 0 && others.length === 0 && !apart) return null;

  const takeApart = async (part: Combined) => {
    if (busy) return;
    setBusy(true);
    setFailure(undefined);
    try {
      await regroup(separate(dive.stored, part));
      setApart(part.id);
    } catch (error) {
      setFailure(messageOf(error));
    }
    setBusy(false);
  };

  return (
    <Section title="Logged in">
      {apart && (
        <p className="origins-apart" ref={status} tabIndex={-1}>
          Now two dives again.
          <Link href={`/dives/${apart}`} className="button">
            Open the other one
          </Link>
        </p>
      )}
      <ul className="plain-list origins">
        <li>{nameOf(own)}</li>
        {combined.map((part) => (
          <li key={part.id}>
            {nameOf(part.sources)}
            <button
              type="button"
              className="button"
              aria-disabled={busy}
              onClick={() => takeApart(part)}
            >
              Make it its own dive
            </button>
          </li>
        ))}
        {others.length > 0 && (
          <li>
            Logged twice?
            <Link href={`/dives/compare?dive=${dive.id}`} className="button">
              Compare with that day
            </Link>
          </li>
        )}
      </ul>
      {failure && <p role="alert">{failure}</p>}
    </Section>
  );
}
