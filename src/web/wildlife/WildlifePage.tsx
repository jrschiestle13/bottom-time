import { useMemo, useRef, useState } from "react";
import { Link, useSearchParams } from "wouter";
import {
  type Animal,
  animalKey,
  animalsIn,
  isFavourite,
  photosByAnimal,
  readSuggestions,
  type Suggestion,
  withSpecies,
} from "../../core/animals";
import { formatDate } from "../../core/dates";
import { countDives, type Species } from "../../core/dive";
import { fieldsOf } from "../../core/draft";
import { type Photo as OwnPhoto, photosOf } from "../../core/photos";
import { pictureAt } from "../api";
import { BackLink } from "../BackLink";
import { PhotoGrid } from "../DivePhotos";
import { LoadProblem } from "../LoadProblem";
import { askFor, Lookup } from "../Lookup";
import { messageOf, useLog } from "../log";
import "../Reference.css";
import "./WildlifePage.css";

export const animalLink = (name: string) => `/wildlife?${new URLSearchParams({ animal: name })}`;

const ALL_WILDLIFE = ["/wildlife", "All wildlife"] as const;

/** Everything seen on any dive, or one animal with where and when. */
export function WildlifePage() {
  const { dives, photos } = useLog();
  const [params] = useSearchParams();
  const animals = useMemo(() => animalsIn(dives ?? []), [dives]);
  const own = useMemo(() => photosByAnimal(dives ?? [], photos), [dives, photos]);
  const wanted = params.get("animal");
  const animal = wanted === null ? undefined : animals.find(({ key }) => key === animalKey(wanted));

  if (animal) {
    return <OneAnimal key={animal.key} animal={animal} own={own.get(animal.key) ?? []} />;
  }
  if (!dives && wanted !== null) {
    return (
      <>
        <title>{`${wanted} · Bottom Time`}</title>
        <BackLink about={wanted} otherwise={ALL_WILDLIFE} />
        <div className="animal-top">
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
              <Picture
                key={own.get(key)?.[0]?.id}
                url={urlOf(own.get(key)?.[0]) ?? species?.photo?.url}
              />
              <span>
                {name}
                {!own.has(key) && species?.photo && <small>Reference photo</small>}
              </span>
              <span>{countDives(dives.length)}</span>
            </Link>
          </li>
        ))}
      </ul>
      {animals.some(({ key, species }) => species?.photo && !own.has(key)) && (
        <p className="animals-about">
          Reference photos are from iNaturalist, not from your dives. Open one for its credit.
        </p>
      )}
    </>
  );
}

function OneAnimal({ animal, own }: { animal: Animal; own: OwnPhoto[] }) {
  const { update, photos } = useLog();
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
      <BackLink about={name} otherwise={ALL_WILDLIFE} />
      <div className="animal-top">
        <h1 ref={heading} tabIndex={-1}>
          {name}
        </h1>
        {species && <p lang="la">{species.latin}</p>}
      </div>
      <div className="animal-page">
        <div>
          <PhotoGrid photos={own} leads animal={name} />
          {own.length > 1 && !own.some((photo) => isFavourite(photo, key)) && (
            <p className="animal-hint">
              Is another one better? Open it and press Make favourite, and it comes first.
            </p>
          )}
          {own.length === 0 && species?.photo && <Reference name={name} photo={species.photo} />}
          {own.length === 0 && species && !species.photo && (
            <p>There is no photo of it that may be shown here.</p>
          )}
          {own.length === 0 && dives.some((dive) => photosOf(dive, photos).length > 0) && (
            <p className="animal-hint">
              Have you got a photo of your own? Open it on its dive and press Tag animals.
            </p>
          )}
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

const urlOf = (photo: OwnPhoto | undefined) => photo && pictureAt(photo.id, "small");

/** Without telling the picture's server which app shows it. */
function Picture({ url, alt = "" }: { url: string | undefined; alt?: string }) {
  const [missing, setMissing] = useState(false);
  if (!url || missing) return <span className="animal-blank" />;
  return (
    <img
      src={url}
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
      <Picture key={photo.url} url={photo.url} alt={`Reference: ${name}`} />
      <figcaption>
        Reference photo, not from your dive. By {photo.by},{" "}
        <a href={`https://www.inaturalist.org/photos/${id}`} rel="noreferrer" target="_blank">
          {photo.licence}, iNaturalist
        </a>
      </figcaption>
    </figure>
  );
}

async function search(query: string): Promise<Suggestion[]> {
  const params = new URLSearchParams({ q: query, per_page: "6", locale: "en" });
  const address = `https://api.inaturalist.org/v1/taxa/autocomplete?${params}`;
  return readSuggestions(await askFor(address));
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
  return (
    <Lookup
      label="Look up at iNaturalist"
      service="iNaturalist"
      start={name}
      action="Look up"
      ask={search}
      hint="Pick the one you saw. The pictures are reference photos from iNaturalist."
      onLook={onLook}
      autoFocus
      buttons={
        <button
          type="button"
          className="button"
          aria-disabled={busy}
          onClick={() => !busy && onCancel()}
        >
          Cancel
        </button>
      }
    >
      {(found) => (
        <ul className="species-found">
          {found.map(({ name: common, ...species }) => (
            <li key={species.taxonId}>
              <button
                type="button"
                className="animal"
                aria-disabled={busy}
                onClick={() => onChoose(species)}
              >
                <Picture url={species.photo?.url} />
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
      )}
    </Lookup>
  );
}
