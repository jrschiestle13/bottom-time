import { type FormEvent, useId, useMemo, useRef, useState } from "react";
import { animalKey, animalsIn, animalsOn, knownAnimals, namesIn } from "../core/animals";
import type { Dive } from "../core/dive";
import { fieldsOf } from "../core/draft";
import type { Photo } from "../core/photos";
import { messageOf, useClearOnceBack, useLog } from "./log";
import "./PhotoAnimals.css";
import { Suggestions } from "./Suggestions";

/** Says which animals are in a photo: those seen on its dive, and another one that then counts as seen there too. */
export function PhotoAnimals({
  photo,
  dive,
  busy,
  setBusy,
  onDone,
}: {
  photo: Photo;
  dive: Dive;
  /** While it is being saved, the form can't be left. */
  busy: boolean;
  setBusy: (busy: boolean) => void;
  onDone: () => void;
}) {
  const { dives = [], update, tagPhoto } = useLog();
  const field = useId();
  const seen = namesIn(dive.wildlife);
  const [ticked, setTicked] = useState(() => animalsOn(photo, dive).map(animalKey));
  const [other, setOther] = useState("");
  const [problem, setProblem] = useState<string>();
  useClearOnceBack(setProblem);
  const box = useRef<HTMLInputElement>(null);
  const everSeen = useMemo(() => animalsIn(dives), [dives]);
  const listed = new Set(seen.map(animalKey));
  const suggestions = knownAnimals(
    everSeen.filter(({ key }) => !listed.has(key)),
    other,
  );

  const save = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setProblem(undefined);
    const name = other.trim();
    const key = animalKey(name);
    try {
      // The dive first: if the photo then fails, trying again finds the animal there.
      if (name && !listed.has(key)) {
        await update(dive, {
          ...fieldsOf(dive),
          wildlife: [...(dive.wildlife ?? []), { name }],
        });
      }
      const names = seen.filter((one) => ticked.includes(animalKey(one)) || animalKey(one) === key);
      await tagPhoto(photo, name && !listed.has(key) ? [...names, name] : names);
      onDone();
    } catch (error) {
      setProblem(messageOf(error));
    }
    setBusy(false);
  };

  return (
    <form className="photo-animals" onSubmit={save}>
      <div className="photo-animals-choice">
        <fieldset>
          <legend>Animals in this photo</legend>
          {seen.map((name, index) => {
            const key = animalKey(name);
            return (
              <label key={key}>
                <input
                  type="checkbox"
                  // biome-ignore lint/a11y/noAutofocus: takes the place of the button just pressed
                  autoFocus={index === 0}
                  checked={ticked.includes(key)}
                  onChange={({ target }) =>
                    setTicked((now) =>
                      target.checked ? [...now, key] : now.filter((one) => one !== key),
                    )
                  }
                />
                <span>{name}</span>
              </label>
            );
          })}
        </fieldset>
        <div className="field">
          <label htmlFor={field}>{seen.length > 0 ? "Another animal" : "Animal"}</label>
          <input
            id={field}
            ref={box}
            type="text"
            value={other}
            maxLength={500}
            autoComplete="off"
            // biome-ignore lint/a11y/noAutofocus: takes the place of the button just pressed
            autoFocus={seen.length === 0}
            onChange={({ target }) => setOther(target.value)}
          />
          <p className="field-hint">It is also added to what you saw on this dive.</p>
        </div>
        {suggestions.length > 0 && (
          <Suggestions
            title="Seen before:"
            typing
            labels={suggestions}
            onPick={(index) => {
              setOther(suggestions[index] ?? "");
              box.current?.focus();
            }}
          />
        )}
      </div>
      {problem && <p role="alert">{problem}</p>}
      <div className="dive-buttons">
        <button type="submit" className="button button-main" aria-disabled={busy}>
          Save
        </button>
        <button
          type="button"
          className="button"
          aria-disabled={busy}
          onClick={() => !busy && onDone()}
        >
          Cancel
        </button>
      </div>
    </form>
  );
}
