import { type SyntheticEvent, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { animalKey, animalsOn, isFavourite } from "../core/animals";
import { formatDate } from "../core/dates";
import type { Dive } from "../core/dive";
import type { Placed } from "../core/photo-times";
import { countPhotos, type Photo, photosOf } from "../core/photos";
import { idsOf } from "../core/places";
import { format } from "../core/units";
import { NotGiven, pictureAt } from "./api";
import type { PageProps } from "./DiveForm";
import "./DivePhotos.css";
import { GooglePhotos } from "./GooglePhotos";
import { messageOf, useLog } from "./log";
import { PhotoAnimals } from "./PhotoAnimals";
import { type Choice, PICTURES, prepare } from "./pictures";
import { andSay, stoppedAt, useTurns } from "./turns";
import { useUnits } from "./units";

interface Shown {
  /** The id of the photo that is open, if any. */
  shown: string | undefined;
  onShow: (id: string | undefined) => void;
  /** Those of which the depth may be known. */
  placed?: Placed[];
}

/** The photos of a dive, adding more, and its album elsewhere. Not there if there are none and nowhere to keep any. */
export function DivePhotos({ dive, setUnsaved, ...shown }: PageProps & Shown & { dive: Dive }) {
  const { photos: all, canKeepPhotos, addPhoto } = useLog();
  const photos = photosOf(dive, all);
  const [message, setMessage] = useState<string>();
  /** Shown instead of the message, so that what is said meanwhile isn't lost. */
  const [progress, setProgress] = useState<string>();
  const busy = progress !== undefined;
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
      setUnsaved(undefined);
    };
  }, [setUnsaved]);

  const add = async (files: Choice[], adds: boolean) => {
    if (!adds) setMessage(undefined);
    setUnsaved("Leave while photos are being added? Those not reached yet won't be.");
    const [already, unread]: [string[], string[]] = [[], []];
    const missing: string[] = [];
    const known = new Set(all.map(({ id }) => id));
    let added = 0;
    let at: Choice | undefined;
    let stopped: string | undefined;
    try {
      for (const [index, file] of files.entries()) {
        if (!isHere.current) return;
        at = file;
        setProgress(`Adding ${index + 1} of ${files.length}…`);
        const ready =
          file.id && known.has(file.id)
            ? "already"
            : await file.open().catch((error) => {
                if (error instanceof NotGiven) return "missing" as const;
                throw error;
              });
        if (!ready) unread.push(file.name);
        else if (ready === "missing") missing.push(file.name);
        else if (ready === "already" || known.has(ready.photo.id)) already.push(file.name);
        else {
          await addPhoto(dive.id, ready);
          known.add(ready.photo.id);
          added++;
        }
      }
    } catch (error) {
      stopped = at && stoppedAt(at, error);
    }
    if (!isHere.current) return;
    setMessage(
      andSay([
        added > 0 && `Added ${countPhotos(added)}.`,
        already.length > 0 && `In your log already: ${already.join(", ")}.`,
        unread.length > 0 && `Can't be opened as a photo: ${unread.join(", ")}.`,
        missing.length > 0 &&
          `Couldn't be fetched from Google Photos: ${missing.join(", ")}. Try again.`,
        stopped,
      ]),
    );
    setProgress(undefined);
    setUnsaved(undefined);
  };

  const choose = useTurns(busy, add);
  const { albumLink } = dive;
  if (!canKeepPhotos && photos.length === 0 && !albumLink) return null;

  return (
    <section className="photos">
      <h2>Photos</h2>
      <Grid photos={photos} {...shown} />
      {(canKeepPhotos || albumLink) && (
        <div className="photos-add">
          {canKeepPhotos && (
            <>
              <PhotoChooser busy={busy} onChoose={choose}>
                Add photos
              </PhotoChooser>
              <GooglePhotos busy={busy} say={setMessage} onChoose={choose} />
            </>
          )}
          {albumLink && (
            <a
              href={albumLink}
              target="_blank"
              rel="noreferrer"
              className="button button-out"
              aria-label="Open the album in a new tab"
            >
              Open the album <span aria-hidden="true">↗</span>
            </a>
          )}
          <p role="status">{progress ?? message}</p>
        </div>
      )}
    </section>
  );
}

const fromFile = (file: File): Choice => ({ name: file.name, open: () => prepare(file) });

/** The button that asks for photos on this device. */
export function PhotoChooser({
  busy,
  isMain = false,
  onChoose,
  children,
}: {
  busy: boolean;
  isMain?: boolean;
  onChoose: (files: Choice[]) => void;
  children: string;
}) {
  const chooser = useRef<HTMLInputElement>(null);
  return (
    <>
      <button
        type="button"
        className={`button ${isMain ? "button-main" : ""}`}
        aria-disabled={busy}
        onClick={() => !busy && chooser.current?.click()}
      >
        {children}
      </button>
      <input
        ref={chooser}
        type="file"
        accept={PICTURES}
        multiple
        hidden
        aria-label="Photos to add"
        onChange={(event) => {
          const files = [...(event.target.files ?? [])];
          // So that choosing the same ones again counts as a change.
          event.target.value = "";
          if (files.length > 0) onChoose(files.map(fromFile));
        }}
      />
    </>
  );
}

/** Small pictures, each of which opens large. */
export function PhotoGrid(props: { photos: Photo[]; leads?: boolean; animal?: string }) {
  const [shown, setShown] = useState<string>();
  return <Grid {...props} shown={shown} onShow={setShown} />;
}

/** The same, for a page that has to know which one is open. */
function Grid({
  photos,
  leads = false,
  animal,
  shown,
  onShow,
  placed,
}: Shown & {
  photos: Photo[];
  /** Whether the first one is shown larger, above the others. */
  leads?: boolean;
  /** The one that all of them show, so that one can be its favourite. */
  animal?: string;
}) {
  const index = photos.findIndex(({ id }) => id === shown);
  const isOpen = index >= 0;
  const list = useRef<HTMLUListElement>(null);
  /** Which one was open last. */
  const last = useRef(0);
  useEffect(() => {
    if (isOpen) last.current = index;
  }, [isOpen, index]);
  useEffect(() => {
    if (!isOpen) return;
    const page = window.location.pathname;
    return () => {
      if (window.location.pathname !== page) return;
      // The picture that was pressed may be deleted by now, and the focus with it.
      if (document.activeElement !== document.body) return;
      const buttons = [...(list.current?.querySelectorAll("button") ?? [])];
      const next = buttons[last.current] ?? buttons.at(-1);
      const instead =
        document.querySelector<HTMLElement>(".photos-add button") ??
        document.querySelector<HTMLElement>("h1[tabindex]");
      (next ?? instead)?.focus();
    };
  }, [isOpen]);
  if (photos.length === 0) return null;
  return (
    <>
      <ul className={`photo-grid ${leads ? "photo-grid-leads" : ""}`} ref={list}>
        {photos.map((photo, place) => (
          <li key={photo.id}>
            <button type="button" onClick={() => onShow(photo.id)}>
              <img
                src={pictureAt(photo.id, leads && place === 0 ? "large" : "small")}
                alt={`${place + 1} of ${photos.length}: ${takenText(photo)}`}
                loading="lazy"
              />
            </button>
          </li>
        ))}
      </ul>
      {photos[index] && (
        <Viewer
          photos={photos}
          index={index}
          animal={animal}
          depth={placed?.find(({ photo }) => photo.id === shown)?.depthMeters}
          show={onShow}
          onClose={() => onShow(undefined)}
        />
      )}
    </>
  );
}

const takenText = ({ takenAt }: Photo) =>
  takenAt ? `${formatDate(takenAt.slice(0, 10))}, ${takenAt.slice(11, 16)}` : "no time recorded";

/** Shorter than this is a tap and not a swipe, in pixels. */
const SWIPE = 50;

interface ViewerProps {
  photos: Photo[];
  index: number;
  animal: string | undefined;
  /** How deep it was taken, in metres. */
  depth: number | undefined;
  show: (id: string) => void;
  onClose: () => void;
}

/** One photo at a time, over the whole window. */
function Viewer({ photos, index, animal, depth, show, onClose }: ViewerProps) {
  const [units] = useUnits();
  const { dives = [], removePhoto, setFavourite } = useLog();
  const [isTagging, setIsTagging] = useState(false);
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef<number>(undefined);
  useEffect(() => dialog.current?.showModal(), []);
  const tagButton = useRef<HTMLButtonElement>(null);
  const photo = photos[index] as Photo;
  const dive = dives.find((one) => idsOf(one).includes(photo.dive));
  const animals = dive ? animalsOn(photo, dive) : [];

  const stopTagging = () => {
    flushSync(() => setIsTagging(false));
    tagButton.current?.focus();
  };

  /** Leaves what is being filled in, and not the photo. */
  const leaveForm = (event: SyntheticEvent) => {
    event.preventDefault();
    if (!busy) stopTagging();
  };

  const step = (by: number) => {
    const next = photos[index + by];
    if (!next || busy || isTagging) return;
    setProblem(undefined);
    show(next.id);
  };

  const isBest = animal !== undefined && isFavourite(photo, animalKey(animal));

  const choose = async () => {
    if (busy || animal === undefined) return;
    setBusy(true);
    setProblem(undefined);
    try {
      await setFavourite(photo, animal, !isBest);
      // With a single photo, the button that was pressed is gone.
      if (photos.length === 1) tagButton.current?.focus();
    } catch (error) {
      setProblem(messageOf(error));
    }
    setBusy(false);
  };

  const remove = async () => {
    if (busy || !window.confirm("Delete this photo for good?")) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const next = photos[index + 1] ?? photos[index - 1];
      await removePhoto(photo);
      if (next) show(next.id);
      else dialog.current?.close();
    } catch (error) {
      setProblem(messageOf(error));
    }
    setBusy(false);
  };

  return (
    <dialog
      ref={dialog}
      className="photo-viewer deep"
      aria-label="Photo"
      onClose={onClose}
      onCancel={(event) => {
        // Such as with the button of a phone that goes back.
        if (isTagging) leaveForm(event);
      }}
      onKeyDown={(event) => {
        const { key } = event;
        // A browser lets a page hold back only the first of several.
        if (key === "Escape" && isTagging) leaveForm(event);
        if (key === "ArrowLeft") step(-1);
        if (key === "ArrowRight") step(1);
      }}
      onTouchStart={({ touches }) => {
        // Two fingers enlarge it.
        touch.current = touches.length === 1 ? touches[0]?.clientX : undefined;
      }}
      onTouchEnd={({ changedTouches }) => {
        const moved = (changedTouches[0]?.clientX ?? 0) - (touch.current ?? Number.NaN);
        // Enlarged, a finger moves the picture around.
        if ((window.visualViewport?.scale ?? 1) > 1.01) return;
        if (Math.abs(moved) > SWIPE) step(moved > 0 ? -1 : 1);
      }}
    >
      <img
        key={photo.id}
        src={pictureAt(photo.id, "large")}
        width={photo.width}
        height={photo.height}
        alt={takenText(photo)}
        onError={() =>
          setProblem("Can't load this photo. Check your connection, or reload the page.")
        }
      />
      {dive && isTagging ? (
        <PhotoAnimals
          photo={photo}
          dive={dive}
          busy={busy}
          setBusy={setBusy}
          onDone={stopTagging}
        />
      ) : (
        <div className="photo-bar">
          <p role="status">
            {problem ??
              [
                `${index + 1} of ${photos.length}`,
                takenText(photo),
                depth !== undefined && format(depth, "depth", units),
                animals.join(", "),
                isBest && (animals.length > 1 ? `favourite of ${animal}` : "favourite"),
              ]
                .filter(Boolean)
                .join(" · ")}
          </p>
          <div className="dive-buttons">
            {animal !== undefined && (photos.length > 1 || isBest) && (
              <button type="button" className="button" aria-disabled={busy} onClick={choose}>
                {isBest ? "Remove as favourite" : "Make favourite"}
              </button>
            )}
            {dive && (
              <button
                type="button"
                className="button"
                ref={tagButton}
                aria-disabled={busy}
                onClick={() => !busy && setIsTagging(true)}
              >
                Tag animals
              </button>
            )}
          </div>
          <div className="dive-buttons">
            {photos.length > 1 && (
              <>
                <button
                  type="button"
                  className="button"
                  aria-disabled={index === 0}
                  onClick={() => step(-1)}
                >
                  Previous
                </button>
                <button
                  type="button"
                  className="button"
                  aria-disabled={index === photos.length - 1}
                  onClick={() => step(1)}
                >
                  Next
                </button>
              </>
            )}
            <button type="button" className="button" aria-disabled={busy} onClick={remove}>
              Delete
            </button>
            <button type="button" className="button" onClick={() => dialog.current?.close()}>
              Close
            </button>
          </div>
        </div>
      )}
    </dialog>
  );
}
