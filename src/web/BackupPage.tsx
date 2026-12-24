import { useRef, useState } from "react";
import { readBackup, writeBackup } from "../core/backup";
import { countDives, type Dive } from "../core/dive";
import { type Series, toDive } from "../core/source";
import { writeUddf } from "../core/uddf";
import { addDives, DamagedReadings, fetchEverything, fetchSeries, listDives } from "./api";
import "./BackupPage.css";
import { messageOf, useLog } from "./log";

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
    const now = new Date();
    const content = writeBackup(dives, now);
    download(content, "json", now);
    // Better to hear it now than on the day it is needed.
    if ("problem" in readBackup(content)) {
      return "Saved, but something in it can't be read back, so it couldn't be restored as it is. Your dives here are fine.";
    }
    return `Saved ${countDives(dives.length)} to your downloads.`;
  };

  const exportUddf = async () => {
    const log: { dive: Dive; series?: Series }[] = [];
    let unread = 0;
    // One after another, because all readings at once can take much memory.
    for (const stored of await listDives()) {
      const series = await fetchSeries(stored).catch((error) => {
        // Damaged readings would otherwise keep every other dive from being exported.
        if (!(error instanceof DamagedReadings)) throw error;
        unread++;
        return undefined;
      });
      log.push({ dive: toDive(stored), series });
    }
    const now = new Date();
    const { content, dives } = writeUddf(log, now);
    const left = log.length - dives;
    const why = "UDDF needs the day, time, greatest depth and duration of each.";
    if (!content) return `Nothing to save. ${why}`;
    download(content, "uddf", now);
    return [
      `Saved ${countDives(dives)} to your downloads.`,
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
    try {
      await addDives(backup.dives, (_, ids) => {
        added += ids.length;
      });
      const already = backup.dives.length - added;
      return `Added ${countDives(added)}.${already ? ` ${already} already here and not changed, even if the backup says something else.` : ""}`;
    } catch (error) {
      if (added === 0) throw error;
      return `Added ${countDives(added)}, then it stopped. ${messageOf(error)} Choose the file again to add the rest.`;
    } finally {
      await reload();
    }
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
            Most of them read UDDF files. Those have no place for everything here, such as wildlife
            and buddies, so this is no backup.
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
function download(content: string, ending: "json" | "uddf", now: Date) {
  const parts = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
  const day = parts.map((part) => String(part).padStart(2, "0")).join("-");
  const type = ending === "json" ? "application/json" : "application/xml";
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `bottom-time-${day}.${ending}`;
  link.click();
  // The browser needs a moment to start reading it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
