import { useState } from "react";
import { readBackup, writeBackup } from "../core/backup";
import { listDives, restoreDives } from "./api";
import "./BackupPage.css";
import { messageOf, useLog } from "./log";

const count = (dives: number) => `${dives} ${dives === 1 ? "dive" : "dives"}`;

export function BackupPage() {
  const { reload } = useLog();
  const [saved, setSaved] = useState<string>();
  const [restored, setRestored] = useState<string>();
  const [busy, setBusy] = useState(false);

  const run = async (work: () => Promise<string>, tell: (message: string) => void) => {
    if (busy) return;
    setBusy(true);
    try {
      tell(await work());
    } catch (error) {
      tell(messageOf(error));
    }
    setBusy(false);
  };

  const save = async () => {
    // Asked for again, in case another device has added something since this page was opened.
    const dives = await listDives();
    const now = new Date();
    download(writeBackup(dives, now), `bottom-time-${now.toISOString().slice(0, 10)}.json`);
    return `Saved ${count(dives.length)} to your downloads.`;
  };

  const restore = async (file: File) => {
    const backup = readBackup(await file.text());
    if ("problem" in backup) return backup.problem;
    try {
      const added = await restoreDives(backup.dives);
      const already = backup.dives.length - added;
      return `Added ${count(added)}.${already ? ` ${already} already here, left as they are.` : ""}`;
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
            onClick={() => run(save, setSaved)}
          >
            Download everything
          </button>
          <p role="status">{saved}</p>
        </section>
        <section>
          <h2>Put a copy back</h2>
          <p>Adds the dives that are missing here. Dives that are already here aren't changed.</p>
          <label className="button file-button">
            Choose a backup file
            <input
              type="file"
              accept=".json,application/json"
              className="visually-hidden"
              aria-disabled={busy}
              onChange={(event) => {
                const file = event.target.files?.[0];
                // So that choosing the same file again counts as a change.
                event.target.value = "";
                if (file) run(() => restore(file), setRestored);
              }}
            />
          </label>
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
