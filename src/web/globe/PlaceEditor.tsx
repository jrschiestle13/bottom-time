import { useEffect, useId, useRef, useState } from "react";
import { countDives } from "../../core/dive";
import { plain } from "../../core/logbook";
import { forgetPlace, othersByDistance, savePlace } from "../../core/place-groups";
import { type Part, type Place, positionOf } from "../../core/places";
import { formatFar } from "../../core/units";
import type { PageProps } from "../DiveForm";
import "../DiveForm.css";
import { messageOf, useClearOnceBack, useLog } from "../log";
import { useUnits } from "../units";
import { nameOf } from "./names";
import "./PlaceEditor.css";

interface Props extends PageProps {
  place: Place;
  places: Place[];
  /** With the key that the place has now. */
  onClose: (key: string | undefined) => void;
}

const narrow = () => matchMedia("(max-width: 700px)").matches;

/** One line to tick: a part of this place, or another place as a whole. */
interface Option {
  key: string;
  name: string;
  parts: Part[];
  dives: number;
  km?: number | undefined;
}

/** Gives a place a name of the diver's own, and says what else belongs to it. The dives stay as they are. */
export function PlaceEditor({ place, places, setUnsaved, onClose }: Props) {
  const { dives = [], groups, saveGroups } = useLog();
  const [units] = useUnits();
  /** Only what the diver changed, here and below, since the rest can change on another device meanwhile. */
  const [typed, setTyped] = useState<string>();
  const original = (place.name ?? "").slice(0, 100);
  const name = typed ?? original;
  const own: Option[] = place.parts.map((part) => ({
    key: part.key,
    name: nameOf(part, part.dives.some(positionOf)),
    parts: [part],
    dives: part.dives.length,
  }));
  const others: Option[] = othersByDistance(places, place).map(({ place: other, km }) => ({
    key: other.key,
    name: nameOf(other, other.position !== undefined),
    parts: other.parts,
    dives: other.dives.length,
    km,
  }));
  /** By part, because places can be combined or taken apart meanwhile. */
  const [changed, setChanged] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [opened] = useState(place);
  // Without its name, only one of its parts is still this place.
  const had = opened.group && !place.group ? opened.parts : [];
  const isTicked = ({ key, parts }: Option) =>
    parts.some(
      (part) =>
        changed.get(part.key) ??
        (own.some((one) => one.key === key) || had.some((one) => one.key === part.key)),
    );
  const [problem, setProblem] = useState<{ at: "name" | "list" | "saving"; text: string }>();
  const [failure, setFailure] = useState<string>();
  useClearOnceBack(setFailure);
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const id = useId();
  const isShown = useRef(true);
  useEffect(() => {
    isShown.current = true;
    heading.current?.focus({ preventScroll: true });
    // On a phone it is below the map.
    heading.current?.scrollIntoView({ block: narrow() ? "start" : "nearest" });
    return () => {
      isShown.current = false;
    };
  }, []);

  const wouldLose = name !== original || changed.size > 0;
  useEffect(() => {
    if (!wouldLose) return;
    setUnsaved("Leave without saving this place?");
    return () => setUnsaved(undefined);
  }, [wouldLose, setUnsaved]);
  const close = (key: string | undefined) => {
    setUnsaved(undefined);
    onClose(key);
  };

  const run = async (work: () => Promise<string | undefined>) => {
    if (busy) return;
    setBusy(true);
    setFailure(undefined);
    try {
      const key = await work();
      // Another page may be open by now, with something unsaved of its own.
      if (isShown.current) close(key);
    } catch (error) {
      setFailure(messageOf(error));
      setBusy(false);
    }
  };

  const save = () => {
    const wanted = name.trim();
    const options = [...own, ...others];
    const chosen = options.filter(isTicked);
    const twin = options.find((one) => !isTicked(one) && plain(one.name) === plain(wanted));
    if (!wanted) {
      setProblem({ at: "name", text: "Give it a name." });
      field.current?.focus();
      return;
    }
    if (chosen.length === 0) {
      setProblem({ at: "list", text: "Tick at least one place." });
      return;
    }
    if (twin) {
      setProblem({
        at: "name",
        text: `${twin.name} isn't ticked below. Tick it to combine them, or choose another name.`,
      });
      field.current?.focus();
      return;
    }
    setProblem(undefined);
    run(async () => {
      const [only] = own;
      const isAsRecorded =
        own.length === 1 && chosen.length === 1 && chosen[0] === only && wanted === only?.name;
      if (isAsRecorded) {
        if (place.group) await saveGroups(forgetPlace(groups, place.group));
        return only.key;
      }
      const group = place.group ?? crypto.randomUUID();
      const parts = chosen.flatMap((one) => one.parts);
      await saveGroups(savePlace(groups, { id: group, name: wanted, parts }, dives));
      return group;
    });
  };

  const line = (option: Option) => {
    const { key, name: called, dives: count, km } = option;
    return (
      <li key={key}>
        <label>
          <input
            type="checkbox"
            checked={isTicked(option)}
            disabled={busy}
            onChange={(event) => {
              const { checked } = event.target;
              setChanged(
                new Map([...changed, ...option.parts.map((part) => [part.key, checked] as const)]),
              );
              setProblem(undefined);
            }}
          />
          <span>
            {called}
            <small>
              {countDives(count)}
              {km !== undefined && `, ${formatFar(km, units)} away`}
            </small>
          </span>
        </label>
      </li>
    );
  };

  return (
    <form
      className="place-edit"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
    >
      <h2 ref={heading} tabIndex={-1}>
        Name and combine
      </h2>
      <p>This changes how places are listed. What is recorded for the dives stays as it is.</p>
      <div className="field">
        <label htmlFor={`${id}-name`}>Name</label>
        <textarea
          id={`${id}-name`}
          ref={field}
          rows={1}
          className="grows"
          value={name}
          maxLength={100}
          autoComplete="off"
          aria-invalid={problem?.at === "name"}
          aria-describedby={problem?.at === "name" ? `${id}-problem` : undefined}
          onChange={(event) => {
            setTyped(event.target.value.replace(/\s*\n\s*/g, " "));
            setProblem(undefined);
          }}
          onKeyDown={(event) => {
            if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
            event.preventDefault();
            event.currentTarget.form?.requestSubmit();
          }}
        />
        {problem?.at === "name" && (
          <p className="field-error" id={`${id}-problem`} role="alert">
            {problem.text}
          </p>
        )}
      </div>
      <fieldset>
        <legend>What belongs to it</legend>
        <ul className="plain-list">{own.map(line)}</ul>
        {place.group && (
          <button
            type="button"
            className="button"
            aria-disabled={busy}
            onClick={() =>
              run(async () => {
                await saveGroups(forgetPlace(groups, place.group ?? ""));
                return undefined;
              })
            }
          >
            Show as recorded
          </button>
        )}
      </fieldset>
      {others.length > 0 && (
        <fieldset>
          <legend>Add another place</legend>
          <ul className="plain-list">{others.map(line)}</ul>
        </fieldset>
      )}
      <div className="place-edit-buttons">
        {problem?.at === "list" && (
          <p className="field-error" role="alert">
            {problem.text}
          </p>
        )}
        {failure && <p role="alert">{failure}</p>}
        <button type="submit" className="button" aria-disabled={busy}>
          {busy ? "Saving" : "Save place"}
        </button>
        <button
          type="button"
          className="button"
          aria-disabled={busy}
          onClick={() => !busy && close(place.key)}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
