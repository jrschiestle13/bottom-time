import { useEffect, useRef, useState } from "react";
import type { Dive } from "../core/dive";
import { type Credit, type Photo, photosOf } from "../core/photos";
import { idsOf } from "../core/places";
import {
  commonsPage,
  commonsSearch,
  licencePage,
  nameOf,
  type Offer,
  readOffers,
  referencesFor,
} from "../core/site-photo";
import { ApiError, pictureAt } from "./api";
import { askFor, Lookup } from "./Lookup";
import { messageOf, useLog } from "./log";
import { prepare } from "./pictures";
import "./Reference.css";
import "./SitePhoto.css";

/**
 * Someone else's photo of the site, for a dive without photos of the diver's own. One that was chosen on this very dive
 * stays until it is removed.
 */
export function SitePhoto({ dive }: { dive: Dive }) {
  const { dives = [], photos, canKeepPhotos, addPhoto, removePhoto } = useLog();
  const [choosing, setChoosing] = useState(false);
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  /** The title of the one that was pressed. What becomes of it is said there, as the list can be long. */
  const [pressed, setPressed] = useState<string>();
  const heading = useRef<HTMLHeadingElement>(null);
  const hasOwn = photosOf(dive, photos).length > 0;
  const shown = referencesFor(dive, dives, photos)
    .filter((photo) => !hasOwn || idsOf(dive).includes(photo.dive))
    .at(-1);
  if (!shown && (!canKeepPhotos || hasOwn)) return null;

  const run = async (doing: string, work: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setMessage(doing);
    try {
      await work();
      setMessage(undefined);
      setChoosing(false);
      // The button that was pressed is gone.
      heading.current?.focus();
    } catch (error) {
      setMessage(messageOf(error));
    }
    setBusy(false);
  };
  /** Only the one shown. An older one can be of a site that this dive is only taken for, because it says less. */
  const removeShown = async () => {
    if (shown) await removePhoto(shown);
  };
  const choose = ({ credit, picture }: Offer) =>
    run("Saving…", async () => {
      const ready = await fetchFrom(picture);
      // Not when it was taken, which would look like something about the dive.
      const { width, height } = ready.photo;
      const photo = { id: crypto.randomUUID(), width, height, credit };
      await addPhoto(dive.id, { ...ready, photo });
      // It is shown from now on in any case. An old one that can't be deleted now only takes room.
      await removeShown().catch(() => {});
    });

  return (
    <section className="photos site-photo">
      <h2 ref={heading} tabIndex={-1}>
        Photo of the site
      </h2>
      {shown?.credit && <Reference key={shown.id} photo={shown} credit={shown.credit} />}
      {choosing ? (
        <Lookup
          label="Look up at Wikimedia Commons"
          service="Wikimedia Commons"
          start={dive.siteName ?? dive.place ?? dive.country}
          action="Look up"
          ask={async (query) => readOffers(await askFor(commonsSearch(query)))}
          hint="Pick one that shows the site. Anyone can add photos there, so look closely."
          nothing="No photos that may be shown here. Try other words."
          onLook={() => setMessage(undefined)}
          autoFocus
          busy={busy}
          buttons={
            <button
              type="button"
              className="button"
              aria-disabled={busy}
              onClick={() => {
                if (busy) return;
                setChoosing(false);
                setMessage(undefined);
                heading.current?.focus();
              }}
            >
              Cancel
            </button>
          }
        >
          {(found) => (
            <ul className="photo-grid site-offers">
              {found.map((offer) => (
                <li key={offer.credit.title}>
                  <button
                    type="button"
                    aria-disabled={busy}
                    onClick={() => {
                      if (busy) return;
                      setPressed(offer.credit.title);
                      choose(offer);
                    }}
                  >
                    <img src={offer.preview} alt="" loading="lazy" referrerPolicy="no-referrer" />
                    <span>{nameOf(offer.credit)}</span>
                    <small>
                      By {offer.credit.by}, {offer.credit.licence}
                    </small>
                  </button>
                  <Outcome message={pressed === offer.credit.title ? message : undefined} />
                </li>
              ))}
            </ul>
          )}
        </Lookup>
      ) : (
        <div className="photos-add">
          {canKeepPhotos && (
            <button
              type="button"
              className="button"
              aria-disabled={busy}
              onClick={() => {
                if (busy) return;
                setMessage(undefined);
                setChoosing(true);
              }}
            >
              {shown ? "Choose another" : "Find a photo"}
            </button>
          )}
          {shown && (
            <button
              type="button"
              className="button"
              aria-disabled={busy}
              onClick={() => {
                if (busy || !window.confirm("Remove it from all your dives at this site?")) return;
                run("Removing…", removeShown);
              }}
            >
              Remove
            </button>
          )}
          <p role="status">{message}</p>
        </div>
      )}
    </section>
  );
}

/** What becomes of a picture that was pressed. It is under it, which can be past the end of the screen. */
function Outcome({ message }: { message: string | undefined }) {
  const line = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (message) line.current?.scrollIntoView?.({ block: "nearest" });
  }, [message]);
  return (
    <p ref={line} role="status">
      {message}
    </p>
  );
}

/** Never without its credit, and never looking like the diver's own. */
function Reference({ photo, credit }: { photo: Photo; credit: Credit }) {
  const [missing, setMissing] = useState(false);
  const licence = licencePage(credit);
  return (
    <figure className="reference">
      {missing ? (
        <p className="reference-missing">Can't load this photo. Check your connection.</p>
      ) : (
        <img
          src={pictureAt(photo.id, "large")}
          alt="Reference of the dive site"
          onError={() => setMissing(true)}
        />
      )}
      <figcaption>
        Reference photo, not from your dive. “{nameOf(credit)}” by {credit.by},{" "}
        {licence ? (
          <a href={licence} rel="noreferrer" target="_blank">
            {credit.licence}
          </a>
        ) : (
          credit.licence
        )}
        ,{" "}
        <a href={commonsPage(credit)} rel="noreferrer" target="_blank">
          Wikimedia Commons
        </a>
        . This copy may be smaller.
      </figcaption>
    </figure>
  );
}

/** A picture from Commons, ready to be kept. Showing theirs directly would lean on their servers each time. */
async function fetchFrom(address: string) {
  const picture = await fetch(address, {
    signal: AbortSignal.timeout(60_000),
    referrerPolicy: "no-referrer",
  })
    .then((response) => (response.ok ? response.blob() : undefined))
    .catch(() => undefined);
  if (!picture) throw new ApiError("Wikimedia Commons can't be reached. Try again in a moment.");
  const ready = await prepare(picture);
  if (!ready) throw new ApiError("That photo can't be opened. Choose another one.");
  return ready;
}
