import { useEffect, useRef, useState } from "react";
import { formatDate } from "../core/dates";
import type { Dive } from "../core/dive";
import { countPhotos, type Photo, photosOf } from "../core/photos";
import { pictureAt } from "./api";
import type { PageProps } from "./DiveForm";
import "./DivePhotos.css";
import { GooglePhotos } from "./GooglePhotos";
import { messageOf, useLog } from "./log";
import { type Choice, PICTURES, prepare } from "./pictures";

/** The photos of a dive, and adding more. Not there if there are none and nowhere to keep any. */
export function DivePhotos({ dive, setUnsaved }: PageProps & { dive: Dive }) {
  const { photos: all, canKeepPhotos, addPhoto } = useLog();
  const photos = photosOf(dive, all);
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const isHere = useRef(false);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
      setUnsaved(undefined);
    };
  }, [setUnsaved]);

  if (!canKeepPhotos && photos.length === 0) return null;

  const add = async (files: Choice[]) => {
    setBusy(true);
    setUnsaved("Leave while photos are being added? Those not reached yet won't be.");
    const [already, unread]: [string[], string[]] = [[], []];
    const known = new Set(all.map(({ id }) => id));
    let added = 0;
    let stopped: string | undefined;
    try {
      for (const [index, file] of files.entries()) {
        if (!isHere.current) return;
        setMessage(`Adding ${index + 1} of ${files.length}…`);
        const ready = file.id && known.has(file.id) ? "already" : await file.open();
        if (!ready) unread.push(file.name);
        else if (ready === "already" || known.has(ready.photo.id)) already.push(file.name);
        else {
          await addPhoto(dive.id, ready);
          known.add(ready.photo.id);
          added++;
        }
      }
    } catch (error) {
      stopped = `${messageOf(error)} Choose them again to add the rest.`;
    }
    if (!isHere.current) return;
    setMessage(
      [
        added > 0 && `Added ${countPhotos(added)}.`,
        already.length > 0 && `In your log already: ${already.join(", ")}.`,
        unread.length > 0 && `Can't be opened as a photo: ${unread.join(", ")}.`,
        stopped,
      ]
        .filter(Boolean)
        .join(" "),
    );
    setBusy(false);
    setUnsaved(undefined);
  };

  return (
    <section className="photos">
      <h2>Photos</h2>
      <PhotoGrid photos={photos} />
      {canKeepPhotos && (
        <div className="photos-add">
          <PhotoChooser busy={busy} onChoose={add}>
            Add photos
          </PhotoChooser>
          <GooglePhotos busy={busy} onChoose={add} />
          <p role="status">{message}</p>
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
export function PhotoGrid({ photos }: { photos: Photo[] }) {
  const [shown, setShown] = useState<string>();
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
      (next ?? document.querySelector<HTMLElement>(".photos-add button"))?.focus();
    };
  }, [isOpen]);
  if (photos.length === 0) return null;
  return (
    <>
      <ul className="photo-grid" ref={list}>
        {photos.map((photo, place) => (
          <li key={photo.id}>
            <button type="button" onClick={() => setShown(photo.id)}>
              <img
                src={pictureAt(photo.id, "small")}
                alt={`${place + 1} of ${photos.length}: ${takenText(photo)}`}
                loading="lazy"
              />
            </button>
          </li>
        ))}
      </ul>
      {photos[index] && (
        <Viewer photos={photos} index={index} show={setShown} onClose={() => setShown(undefined)} />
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
  show: (id: string) => void;
  onClose: () => void;
}

/** One photo at a time, over the whole window. */
function Viewer({ photos, index, show, onClose }: ViewerProps) {
  const { removePhoto } = useLog();
  const [problem, setProblem] = useState<string>();
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const touch = useRef<number>(undefined);
  useEffect(() => dialog.current?.showModal(), []);
  const photo = photos[index] as Photo;

  const step = (by: number) => {
    const next = photos[index + by];
    if (!next || busy) return;
    setProblem(undefined);
    show(next.id);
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
      onKeyDown={({ key }) => {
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
      <div className="photo-bar">
        <p role="status">{problem ?? `${index + 1} of ${photos.length} · ${takenText(photo)}`}</p>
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
    </dialog>
  );
}
