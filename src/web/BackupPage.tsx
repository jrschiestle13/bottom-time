import { useRef, useState } from "react";
import { readBackup, writeBackup } from "../core/backup";
import { formatDate } from "../core/dates";
import { countDives } from "../core/dive";
import { type PlaceGroup, restoreGroups } from "../core/place-groups";
import { maybeMissing } from "../core/reimport";
import { shownFields, toDive } from "../core/source";
import { UddfWriter } from "../core/uddf";
import {
  addDives,
  DamagedReadings,
  fetchEverything,
  fetchPlaces,
  fetchSeries,
  listDives,
  savePlaces,
} from "./api";
import "./BackupPage.css";
import { messageOf, useLog } from "./log";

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

export function BackupPage() {
  const { reload } = useLog();
  const [saved, setSaved] = useState<string>();
  const [exported, setExported] = useState<string>();
  const [restored, setRestored] = useState<string>();
  const [busy, setBusy] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);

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
    const now = new Date();
    const content = writeBackup(dives, groups, now);
    download([content], "json", now);
    // Better to hear it now than on the day it is needed.
    if ("problem" in readBackup(content)) {
      return "Saved, but something in it can't be read back, so it couldn't be restored as it is. Your dives here are fine.";
    }
    return `Saved ${countDives(dives.length)} to your downloads.`;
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
      names = await restoreNames(backup.placeGroups);
    } catch (error) {
      if (added === 0) throw error;
      return `Added ${countDives(added)}, then it stopped. ${messageOf(error)} Choose the file again to add the rest.`;
    } finally {
      await reload();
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
          <p>One file with every dive and everything recorded about it. Keep it somewhere else.</p>
          <button
            type="button"
            className="button"
            aria-disabled={busy}
            onClick={() => run("Saving…", save, setSaved)}
          >
            Download everything
          </button>
          <p role="status">{saved}</p>
        </section>
        <section>
          <h2>Put a copy back</h2>
          <p>Adds the dives that are missing here. Dives that are already here aren't changed.</p>
          <button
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
        </section>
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

/** Saves a file named after today. */
function download(content: string[], ending: "json" | "uddf", now: Date) {
  const parts = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
  const day = parts.map((part) => String(part).padStart(2, "0")).join("-");
  const type = ending === "json" ? "application/json" : "application/xml";
  const url = URL.createObjectURL(new Blob(content, { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `bottom-time-${day}.${ending}`;
  link.click();
  // The browser needs a moment to start reading it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
