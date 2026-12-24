import { useRef, useState } from "react";
import { readBackup, writeBackup } from "../core/backup";
import { countDives } from "../core/dive";
import { addDives, fetchEverything } from "./api";
import "./BackupPage.css";
import { messageOf, useLog } from "./log";

export function BackupPage() {
  const { reload } = useLog();
  const [saved, setSaved] = useState<string>();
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
    const parts = [now.getFullYear(), now.getMonth() + 1, now.getDate()];
    const day = parts.map((part) => String(part).padStart(2, "0")).join("-");
    download(content, `bottom-time-${day}.json`);
    // Better to hear it now than on the day it is needed.
    if ("problem" in readBackup(content)) {
      return "Saved, but something in it can't be read back, so it couldn't be restored as it is. Your dives here are fine.";
    }
    return `Saved ${countDives(dives.length)} to your downloads.`;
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
      </div>
    </>
  );
}

function download(content: string, name: string) {
  const url = URL.createObjectURL(new Blob([content], { type: "application/json" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  // The browser needs a moment to start reading it.
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}
