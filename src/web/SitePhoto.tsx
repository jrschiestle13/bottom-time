import { useRef, useState } from "react";
import type { Dive } from "../core/dive";
import { type Credit, type Photo, photosOf } from "../core/photos";
import { idsOf } from "../core/places";
import { commonsPage, licencePage, nameOf, referencesFor } from "../core/site-photo";
import { pictureAt } from "./api";
import { messageOf, useLog } from "./log";
import "./Reference.css";

/**
 * Someone else's photo of the site, for a dive without photos of the diver's own. One that was chosen on this very dive
 * stays until it is removed. They can't be added any more, but those that were are kept.
 */
export function SitePhoto({ dive }: { dive: Dive }) {
  const { dives = [], photos, removePhoto } = useLog();
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const hasOwn = photosOf(dive, photos).length > 0;
  const references = referencesFor(dive, dives, photos).filter(
    (photo) => !hasOwn || idsOf(dive).includes(photo.dive),
  );
  const shown = references.at(-1);
  // What became of it is still said once it is gone.
  if (!shown && !message) return null;

  const remove = async (photo: Photo) => {
    if (busy || !window.confirm("Remove it from all your dives at this site for good?")) return;
    setBusy(true);
    setMessage("Removing…");
    try {
      await removePhoto(photo);
      setMessage(references.length > 1 ? "Removed. This is an older one." : "Removed.");
      // The button that was pressed is gone.
      heading.current?.focus();
    } catch (error) {
      setMessage(messageOf(error));
    }
    setBusy(false);
  };

  return (
    <section className="photos">
      <h2 ref={heading} tabIndex={-1}>
        Photo of the site
      </h2>
      {shown?.credit && <Reference key={shown.id} photo={shown} credit={shown.credit} />}
      <div className="photos-add">
        {shown && (
          <button
            type="button"
            className="button"
            aria-disabled={busy}
            onClick={() => remove(shown)}
          >
            Remove
          </button>
        )}
        <p role="status">{message}</p>
      </div>
    </section>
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
