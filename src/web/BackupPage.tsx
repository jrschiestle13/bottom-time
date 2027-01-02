import { useRef, useState } from "react";
import { readBackup, writeBackup } from "../core/backup";
import { dayOfClock, formatDate } from "../core/dates";
import { countDives } from "../core/dive";
import { countPhotos } from "../core/photos";
import { type PlaceGroup, restoreGroups } from "../core/place-groups";
import { maybeMissing } from "../core/reimport";
import { shownFields, toDive } from "../core/source";
import { restoreTraining, type TrainingEntry } from "../core/training";
import { UddfWriter } from "../core/uddf";
import {
  addDives,
  DamagedReadings,
  fetchEverything,
  fetchPhotos,
  fetchPlaces,
  fetchSeries,
  fetchTraining,
  listDives,
  savePlaces,
  saveTraining,
} from "./api";
import "./BackupPage.css";
import { messageOf, useLog } from "./log";
import { gain, Tally } from "./motion/Tally";
import { type Restored, restorePhotos, savePhotos } from "./photo-backup";

/** The photos and dives as they are now, in case another device has added something since this page was opened. */
async function fetchLog() {
  const [{ photos }, dives] = await Promise.all([fetchPhotos(), listDives()]);
  return { photos, dives: dives.map(toDive) };
}

/** Adds the names of places in a backup, and says so. The dives are in the log by then, whatever happens here. */
async function restoreNames(groups: PlaceGroup[]): Promise<string | undefined> {
  if (groups.length === 0) return undefined;
  try {
    const here = await fetchPlaces();
    const all = restoreGroups(here.groups, groups);
    if (JSON.stringify(all) === JSON.stringify(here.groups)) return undefined;
    await savePlaces(here, all);
    return "Put back your names for places.";
  } catch (error) {
    return `Your names for places weren't put back. ${messageOf(error)} Choose the file again to try once more.`;
  }
}

/** The same for certifications, plans and goals. */
async function restoreEntries(entries: TrainingEntry[]): Promise<string | undefined> {
  if (entries.length === 0) return undefined;
  try {
    const here = await fetchTraining();
    const all = restoreTraining(here.entries, entries);
    if (all.length === here.entries.length) return undefined;
    await saveTraining(here, all);
    return "Put back your training.";
  } catch (error) {
    return `Your training wasn't put back. ${messageOf(error)} Choose the file again to try once more.`;
  }
}

export function BackupPage() {
  const { dives, reload, photos, canKeepPhotos, addPhoto } = useLog();
  const [saved, setSaved] = useState<string>();
  const [exported, setExported] = useState<string>();
  const [restored, setRestored] = useState<string>();
  /** Counts the times that dives were added, each with its bubbles. */
  const [gains, setGains] = useState(0);
  const [photosSaved, setPhotosSaved] = useState<string>();
  const [photosRestored, setPhotosRestored] = useState<string>();
  const [busy, setBusy] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  const choose = useRef<HTMLButtonElement>(null);
  const photoChooser = useRef<HTMLInputElement>(null);

  const run = async (
    doing: string,
    work: () => Promise<string>,
    tell: (message: string) => void,
  ) => {
    if (busy) return;
    setBusy(true);
    tell(doing);
    try {
      tell(await work());
    } catch (error) {
      tell(messageOf(error));
    }
    setBusy(false);
  };

  const save = async () => {
    // Asked for again, in case another device has added something since this page was opened.
    const dives = await fetchEverything();
    const { groups } = await fetchPlaces();
    const { entries } = await fetchTraining();
    const now = new Date();
    const content = writeBackup(dives, groups, entries, now);
    download([content], "json", now);
    // Better to hear it now than on the day it is needed.
    if ("problem" in readBackup(content)) {
      return "Saved, but something in it can't be read back, so it couldn't be restored as it is. Your dives here are fine.";
    }
    return `Saved ${countDives(dives.length)} to your downloads.`;
  };

  const saveAllPhotos = async () => {
    const now = new Date();
    const { photos, dives } = await fetchLog();
    const { files, saved } = await savePhotos(
      photos,
      dives,
      (content, number) => download([content], "zip", now, `-photos-${number}`),
      (done) => setPhotosSaved(`Saving ${done + 1} of ${photos.length}…`),
    );
    const left = photos.length - saved;
    const where = files === 1 ? "one file" : `${files} files. Keep them all`;
    return `Saved ${countPhotos(saved)} to your downloads, in ${where}.${left > 0 ? ` ${left} left out, because their pictures are gone.` : ""}`;
  };

  const putPhotosBack = async (files: File[]) => {
    const result: Restored = {
      added: 0,
      already: 0,
      homeless: 0,
      damaged: 0,
      uncredited: 0,
      other: 0,
    };
    let stopped: string | undefined;
    try {
      const { photos, dives } = await fetchLog();
      await restorePhotos(files, photos, dives, addPhoto, result, (done, all) =>
        setPhotosRestored(`Looking at ${done + 1} of ${all}…`),
      );
    } catch (error) {
      stopped = `Then it stopped. ${messageOf(error)} Choose the files again to add the rest.`;
    }
    const { added, already, homeless, damaged, uncredited, other } = result;
    return [
      `Added ${countPhotos(added)}.`,
      already > 0 && `${already} already here.`,
      homeless > 0 &&
        `${homeless} not added, because their dive isn't in your log. If you haven't put your dives back yet, do that first.`,
      damaged > 0 && `${damaged} can't be opened.`,
      uncredited > 0 &&
        `${uncredited} not added, because the file doesn't say who took ${uncredited === 1 ? "it" : "them"}.`,
      other > 0 && `Not a backup of photos: ${other} of the ${files.length} files you chose.`,
      stopped,
    ]
      .filter(Boolean)
      .join(" ");
  };

  const exportUddf = async () => {
    const file = new UddfWriter();
    let [added, left, unread] = [0, 0, 0];
    // One after another, because all readings at once can take much memory.
    for (const stored of await listDives()) {
      let damaged = false;
      const series = await fetchSeries(stored).catch((error) => {
        // Damaged readings would otherwise keep every other dive from being exported.
        if (!(error instanceof DamagedReadings)) throw error;
        damaged = true;
        return undefined;
      });
      if (file.add(toDive(stored), series)) {
        added++;
        if (damaged) unread++;
      } else left++;
    }
    const why =
      "UDDF needs the day, time, greatest depth and duration of each. Fill those in to include them.";
    if (added + left === 0) return "There are no dives to save yet.";
    if (added === 0) return `Nothing to save. ${why}`;
    const now = new Date();
    download(file.finish(now), "uddf", now);
    return [
      `Saved ${countDives(added)} to your downloads.`,
      left > 0 && `Left out ${left}: ${why}`,
      unread > 0 &&
        `The readings of ${countDives(unread)} couldn't be read, so the profile is missing there.`,
    ]
      .filter(Boolean)
      .join(" ");
  };

  const restore = async (file: File) => {
    const backup = readBackup(await file.text());
    if ("problem" in backup) return backup.problem;
    let added = 0;
    let names: string | undefined;
    try {
      await addDives(backup.dives, (_, ids) => {
        added += ids.length;
      });
      const told = [await restoreNames(backup.placeGroups), await restoreEntries(backup.training)];
      names = told.filter(Boolean).join(" ") || undefined;
    } catch (error) {
      if (added === 0) throw error;
      return `Added ${countDives(added)}, then it stopped. ${messageOf(error)} Choose the file again to add the rest.`;
    } finally {
      await reload();
      // Not once this page is left, or the next one with a count would tell.
      if (dives && added > 0 && choose.current) {
        gain(dives.length, choose.current);
        setGains((count) => count + 1);
      }
    }
    const rest = backup.dives.length - added;
    if (rest === 0) return [`Added ${countDives(added)}.`, names].filter(Boolean).join(" ");
    const log = await listDives().catch(() => undefined);
    if (!log) {
      const unsure = `${rest} not added, and your log can't be loaded right now to see why. Choose the file again later to find out.`;
      return [`Added ${countDives(added)}.`, unsure, names].filter(Boolean).join(" ");
    }
    const missing = maybeMissing(backup.dives, log);
    const already = rest - missing.length;
    const when = missing.map(({ fields, sources }) => {
      const { date } = shownFields(fields, sources);
      return date ? formatDate(date) : "no date";
    });
    return [
      `Added ${countDives(added)}.`,
      names,
      already > 0 &&
        `${already} already here and not changed, even if the backup says something else.`,
      missing.length > 0 &&
        `${missing.length} not added, because your log has a dive that may be the same: ${[...new Set(when)].join(", ")}. If one is missing, add it by hand.`,
    ]
      .filter(Boolean)
      .join(" ");
  };

  return (
    <>
      <title>Backup · Bottom Time</title>
      <h1 className="heading">Backup</h1>
      <div className="backup">
        <section>
          <h2>Save a copy</h2>
          <p>
            One file with every dive, everything recorded about it and your training
            {photos.length > 0 && ", except photos"}. Keep it somewhere else.
          </p>
          <button
            type="button"
            className="button"
            aria-disabled={busy}
            onClick={() => run("Saving…", save, setSaved)}
          >
            Download your dives
          </button>
          <p role="status">{saved}</p>
        </section>
        <section>
          <h2>Put a copy back</h2>
          <p>Adds the dives that are missing here. Dives that are already here aren't changed.</p>
          <button
            ref={choose}
            type="button"
            className="button"
            aria-disabled={busy}
            onClick={() => !busy && chooser.current?.click()}
          >
            Choose a backup file
          </button>
          <input
            ref={chooser}
            type="file"
            accept=".json,application/json"
            hidden
            onChange={(event) => {
              const file = event.target.files?.[0];
              // So that choosing the same file again counts as a change.
              event.target.value = "";
              if (file) run("Restoring…", () => restore(file), setRestored);
            }}
          />
          <p role="status">{restored}</p>
          {gains > 0 && <Tally key={gains} />}
        </section>
        {(canKeepPhotos || photos.length > 0) && (
          <>
            <section>
              <h2>Save your photos</h2>
              <p>
                All photos in the log, with a folder for each dive. They are the smaller copies kept
                here, so keep your originals too.
              </p>
              <button
                type="button"
                className="button"
                aria-disabled={busy || photos.length === 0}
                onClick={() => photos.length > 0 && run("Saving…", saveAllPhotos, setPhotosSaved)}
              >
                Download photos
              </button>
              <p role="status">
                {photosSaved ?? (photos.length === 0 && "There are no photos to save yet.")}
              </p>
            </section>
            <section>
              <h2>Put photos back</h2>
              <p>Adds the photos that are missing here. Put your dives back first.</p>
              <button
                type="button"
                className="button"
                aria-disabled={busy}
                onClick={() => !busy && photoChooser.current?.click()}
              >
                Choose photo files
              </button>
              <input
                ref={photoChooser}
                type="file"
                accept=".zip,application/zip,image/jpeg"
                multiple
                hidden
                aria-label="Files with photos"
                onChange={(event) => {
                  const files = [...(event.target.files ?? [])];
                  event.target.value = "";
                  if (files.length > 0) {
                    run("Reading…", () => putPhotosBack(files), setPhotosRestored);
                  }
                }}
              />
              <p role="status">{photosRestored}</p>
            </section>
          </>
        )}
        <section>
          <h2>Take it to another dive program</h2>
          <p>
            Most of them read UDDF files. Some things are left out, such as wildlife, buddies and
            tanks without a starting pressure, so this is no backup.
          </p>
          <button
            type="button"
            className="button"
            aria-disabled={busy}
            onClick={() => run("Saving…", exportUddf, setExported)}
          >
            Download as UDDF
          </button>
          <p role="status">{exported}</p>
        </section>
      </div>
    </>
  );
}

const TYPES = { json: "application/json", uddf: "application/xml", zip: "application/zip" };

/** Saves a file named after today. */
function download(content: BlobPart[], ending: keyof typeof TYPES, now: Date, about = "") {
  const url = URL.createObjectURL(new Blob(content, { type: TYPES[ending] }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `bottom-time-${dayOfClock(now)}${about}.${ending}`;
  link.click();
  // The browser needs a moment to start reading it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
