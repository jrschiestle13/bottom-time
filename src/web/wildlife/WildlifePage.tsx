import { type FormEvent, useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "wouter";
import {
  type Animal,
  animalKey,
  animalsIn,
  readSuggestions,
  type Suggestion,
  withSpecies,
} from "../../core/animals";
import { formatDate } from "../../core/dates";
import { countDives, type Species } from "../../core/dive";
import { fieldsOf } from "../../core/draft";
import { LoadProblem } from "../LoadProblem";
import { messageOf, useLog } from "../log";
import "./WildlifePage.css";

export const animalLink = (name: string) => `/wildlife?${new URLSearchParams({ animal: name })}`;

/** Everything seen on any dive, or one animal with where and when. */
export function WildlifePage() {
  const { dives } = useLog();
  const [params] = useSearchParams();
  const animals = useMemo(() => animalsIn(dives ?? []), [dives]);
  const wanted = params.get("animal");
  const animal = wanted === null ? undefined : animals.find(({ key }) => key === animalKey(wanted));

  if (animal) return <OneAnimal key={animal.key} animal={animal} />;
  if (!dives && wanted !== null) {
    return (
      <>
        <title>{`${wanted} · Bottom Time`}</title>
        <div className="animal-top">
          <Link href="/wildlife" className="button">
            All wildlife
          </Link>
          <h1>{wanted}</h1>
        </div>
        <LoadProblem />
      </>
    );
  }
  return (
    <>
      <title>Wildlife · Bottom Time</title>
      <h1 className="heading">
        {animals.length > 0
          ? `${animals.length} ${animals.length === 1 ? "animal" : "animals"}`
          : "Wildlife"}
      </h1>
      <LoadProblem />
      {dives && wanted !== null && <p className="notice">{wanted} isn't on any dive.</p>}
      {dives && animals.length === 0 && (
        <p className="notice">
          Nothing yet. What you list under "Seen" on a dive shows up here.
          <Link href="/dives" className="button">
            Go to your dives
          </Link>
        </p>
      )}
      <ul className="animals">
        {animals.map(({ key, name, species, dives }) => (
          <li key={key}>
            <Link href={animalLink(name)} className="animal">
              {species?.photo ? (
                <Picture photo={species.photo} />
              ) : (
                <span className="animal-blank" />
              )}
              <span>{name}</span>
              <span>{countDives(dives.length)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {animals.some(({ species }) => species?.photo) && (
        <p className="animals-about">
          The pictures are reference photos from iNaturalist, not from your dives. Open one for its
          credit.
        </p>
      )}
    </>
  );
}

function OneAnimal({ animal }: { animal: Animal }) {
  const { update } = useLog();
  const { key, name, species, dives } = animal;
  const [choosing, setChoosing] = useState(false);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);

  const close = () => {
    setChoosing(false);
    setFailure(undefined);
    heading.current?.focus();
  };

  const choose = async (chosen: Species | undefined) => {
    if (busy) return;
    setBusy(true);
    setFailure(undefined);
    let done = 0;
    try {
      for (const dive of dives) {
        const wildlife = withSpecies(dive.wildlife, key, chosen);
        await update(dive, { ...fieldsOf(dive), wildlife });
        done++;
      }
      close();
    } catch (error) {
      const some = `It is changed on ${done} of the ${countDives(dives.length)}. Do it again for the rest.`;
      setFailure(done > 0 ? `${messageOf(error)} ${some}` : messageOf(error));
    }
    setBusy(false);
  };

  return (
    <>
      <title>{`${name} · Bottom Time`}</title>
      <div className="animal-top">
        <Link href="/wildlife" className="button">
          All wildlife
        </Link>
        <h1 ref={heading} tabIndex={-1}>
          {name}
        </h1>
        {species && <p lang="la">{species.latin}</p>}
      </div>
      <div className="animal-page">
        <div>
          {species?.photo && <Reference name={name} photo={species.photo} />}
          {species && !species.photo && <p>There is no photo of it that may be shown here.</p>}
          {failure && (
            <p role="alert" className="animal-failure">
              {failure}
            </p>
          )}
          {choosing ? (
            <Chooser
              name={name}
              busy={busy}
              onLook={() => setFailure(undefined)}
              onChoose={choose}
              onCancel={close}
            />
          ) : (
            <div className="animal-buttons">
              <button type="button" className="button" onClick={() => setChoosing(true)}>
                {species ? "Choose another species" : "Find the species and a photo"}
              </button>
              {species && (
                <button
                  type="button"
                  className="button"
                  aria-disabled={busy}
                  onClick={() => choose(undefined)}
                >
                  Remove the species
                </button>
              )}
            </div>
          )}
        </div>
        <section>
          <h2>Seen on {countDives(dives.length)}</h2>
          <ul className="animal-dives">
            {dives.map((dive) => (
              <li key={dive.id}>
                <Link href={`/dives/${dive.id}`}>
                  <span>
                    {[dive.siteName ?? "Site not recorded", dive.place ?? dive.country]
                      .filter(Boolean)
                      .join(", ")}
                  </span>
                  <span>{dive.date ? formatDate(dive.date) : "No date"}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

type Photo = NonNullable<Species["photo"]>;

/** Without telling the picture's server which app shows it. */
function Picture({ photo, alt = "" }: { photo: Photo; alt?: string }) {
  const [missing, setMissing] = useState(false);
  if (missing) return <span className="animal-blank" />;
  return (
    <img
      src={photo.url}
      alt={alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setMissing(true)}
    />
  );
}

/** Never without its credit, and never looking like the diver's own. */
function Reference({ name, photo }: { name: string; photo: Photo }) {
  const id = /photos\/(\d+)/.exec(photo.url)?.[1];
  return (
    <figure className="reference">
      <Picture key={photo.url} photo={photo} alt={`Reference: ${name}`} />
      <figcaption>
        Reference photo, not from your dive. By {photo.by},{" "}
        <a href={`https://www.inaturalist.org/photos/${id}`} rel="noreferrer" target="_blank">
          {photo.licence}, iNaturalist
        </a>
      </figcaption>
    </figure>
  );
}

/** Asks iNaturalist, and only when told to. */
async function search(query: string): Promise<Suggestion[]> {
  const params = new URLSearchParams({ q: query, per_page: "6", locale: "en" });
  const response = await fetch(`https://api.inaturalist.org/v1/taxa/autocomplete?${params}`, {
    signal: AbortSignal.timeout(15_000),
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) throw new Error(`iNaturalist answered ${response.status}`);
  return readSuggestions(await response.json());
}

function Chooser({
  name,
  busy,
  onLook,
  onChoose,
  onCancel,
}: {
  name: string;
  busy: boolean;
  onLook: () => void;
  onChoose: (species: Species) => void;
  onCancel: () => void;
}) {
  const [query, setQuery] = useState(name);
  const [found, setFound] = useState<Suggestion[]>();
  const [status, setStatus] = useState<string>();
  // Only the last search counts, whichever answer comes last.
  const latest = useRef(0);

  const look = async (event: FormEvent) => {
    event.preventDefault();
    if (!query.trim()) return;
    const turn = ++latest.current;
    onLook();
    setStatus("Looking…");
    let answer: Suggestion[] | undefined;
    let said = "iNaturalist can't be reached. Try again in a moment.";
    try {
      answer = await search(query.trim());
      said =
        answer.length > 0
          ? "Pick the one you saw. The pictures are reference photos from iNaturalist."
          : "Nothing by that name. Try another one.";
    } catch {}
    if (turn !== latest.current) return;
    setFound(answer);
    setStatus(said);
  };

  return (
    <form className="chooser" onSubmit={look}>
      <label>
        Look up at iNaturalist
        <input
          type="search"
          value={query}
          // biome-ignore lint/a11y/noAutofocus: it takes the place of the button just pressed
          autoFocus
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>
      <div className="chooser-buttons">
        <button type="submit" className="button">
          Look up
        </button>
        <button
          type="button"
          className="button"
          aria-disabled={busy}
          onClick={() => !busy && onCancel()}
        >
          Cancel
        </button>
      </div>
      <p role="status">{status}</p>
      <ul>
        {found?.map(({ name: common, ...species }) => (
          <li key={species.taxonId}>
            <button
              type="button"
              className="animal"
              aria-disabled={busy}
              onClick={() => onChoose(species)}
            >
              {species.photo ? (
                <Picture photo={species.photo} />
              ) : (
                <span className="animal-blank" />
              )}
              <span>
                {common}
                {common !== species.latin && <small lang="la">{species.latin}</small>}
                {species.photo && (
                  <small>
                    Photo by {species.photo.by}, {species.photo.licence}
                  </small>
                )}
              </span>
              <span>This one</span>
            </button>
          </li>
        ))}
      </ul>
    </form>
  );
}
