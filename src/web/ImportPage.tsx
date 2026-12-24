import { useRef, useState } from "react";
import { Link } from "wouter";
import type { SavedDive } from "../core/backup";
import { formatDate } from "../core/dates";
import { type Found, sourceName } from "../core/source";
import { readSuunto } from "../core/suunto";
import { format } from "../core/units";
import { addDives } from "./api";
import { pack } from "./pack";
import "./ImportPage.css";
import { messageOf, useLog } from "./log";
import { UnitsSwitch, useUnits } from "./units";

interface Item {
  /** The dive's id once it is added. Made now, so that trying again after a lost answer is safe. */
  id: string;
  fileName: string;
  found?: Found;
  /** Waiting to be added, added, or not going to be. */
  state: "new" | "added" | "skipped";
  /** Why it isn't going to be added. */
  message?: string;
}

const count = (dives: number) => `${dives} ${dives === 1 ? "dive" : "dives"}`;
const ALREADY = "Already in your log.";

export function ImportPage() {
  const { dives, problem, reload } = useLog();
  const [items, setItems] = useState<Item[]>([]);
  const [failure, setFailure] = useState<string>();
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);

  const logged = new Set(dives?.flatMap(({ sources }) => sources.map(sourceName)));
  // Checked while showing, because the log may arrive after the files.
  const shown = items.map(
    (item): Item =>
      item.state === "new" && item.found && logged.has(sourceName(item.found.source))
        ? { ...item, state: "skipped", message: ALREADY }
        : item,
  );
  const waiting = shown.filter(({ state }) => state === "new");

  const choose = async (files: File[]) => {
    setBusy(true);
    const read: Item[] = [];
    const seen = new Set(items.flatMap(({ found }) => (found ? sourceName(found.source) : [])));
    for (const file of files) {
      const result = await file.text().then(readSuunto, () => ({
        problem: "This file couldn't be opened.",
      }));
      const item = () => ({ id: crypto.randomUUID(), fileName: file.name });
      if ("problem" in result) {
        read.push({ ...item(), state: "skipped", message: result.problem });
        continue;
      }
      for (const found of result.found) {
        const name = sourceName(found.source);
        read.push(
          seen.has(name)
            ? { ...item(), found, state: "skipped", message: "The same dive as another one here." }
            : { ...item(), found, state: "new" },
        );
        seen.add(name);
      }
    }
    setItems([...items, ...read]);
    setBusy(false);
  };

  const add = async () => {
    setBusy(true);
    setFailure(undefined);
    try {
      const packed: SavedDive[] = [];
      for (const { id, found } of waiting) if (found) packed.push(await packDive(id, found));
      await addDives(packed, (sent, added) =>
        setItems((all) =>
          all.map((item) => {
            if (added.includes(item.id)) return { ...item, state: "added" };
            if (sent.includes(item.id)) return { ...item, state: "skipped", message: ALREADY };
            return item;
          }),
        ),
      );
    } catch (error) {
      setFailure(messageOf(error));
    }
    await reload();
    setBusy(false);
  };

  const added = shown.filter(({ state }) => state === "added").length;

  return (
    <>
      <title>Import · Bottom Time</title>
      <h1 className="heading">Import</h1>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping is extra; the button does the same */}
      <div
        className={`import-choose ${over ? "import-over" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (!busy) choose([...event.dataTransfer.files]);
        }}
      >
        <p>
          Choose the JSON files you exported from the Suunto app, or drop them here. You see what is
          in them before anything is added.
        </p>
        <button
          type="button"
          className={`button ${items.length === 0 ? "button-main" : ""}`}
          aria-disabled={busy}
          onClick={() => !busy && chooser.current?.click()}
        >
          {items.length === 0 ? "Choose files" : "Choose more files"}
        </button>
        <input
          ref={chooser}
          type="file"
          multiple
          hidden
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            // So that choosing the same file again counts as a change.
            event.target.value = "";
            choose(files);
          }}
        />
      </div>

      {shown.length > 0 && (
        <>
          <div className="import-line">
            <p role="status">
              {waiting.length > 0
                ? `${count(waiting.length)} to add.`
                : added > 0
                  ? `Added ${count(added)}.`
                  : "Nothing new in these files."}
            </p>
            <UnitsSwitch />
          </div>
          {/* The log has to be known first, to say which dives are already in it. */}
          {problem && (
            <p role="alert" className="import-line">
              {problem}
            </p>
          )}
          {failure && (
            <p role="alert" className="import-line">
              {failure} What isn't added yet is still listed here.
            </p>
          )}
          <div className="import-actions">
            {waiting.length > 0 ? (
              <button
                type="button"
                className="button button-main"
                aria-disabled={busy || !dives}
                onClick={() => {
                  if (!busy && dives) add();
                }}
              >
                Add {count(waiting.length)}
              </button>
            ) : (
              <Link href="/dives" className="button button-main">
                Go to your dives
              </Link>
            )}
          </div>
          <ul className="import-rows">
            {shown.map((item) => (
              <Row key={item.id} item={item} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Row({ item: { fileName, found, state, message } }: { item: Item }) {
  const [units] = useUnits();
  const fields = found?.source.fields;
  const { date, entryTime, maxDepthMeters: depth, durationSeconds: duration } = fields ?? {};
  const { minWaterTempCelsius: cold } = fields ?? {};
  return (
    <li className={state === "skipped" ? "import-skipped" : ""}>
      <h2>{date ? [formatDate(date), entryTime].filter(Boolean).join(", ") : fileName}</h2>
      {found && (
        <p>
          <span>{depth === undefined ? "No depth" : format(depth, "depth", units)}</span>
          <span>
            {duration === undefined ? "No dive time" : format(duration, "duration", units)}
          </span>
          {cold !== undefined && <span>{format(cold, "temperature", units)}</span>}
          {found.series.tankBar && <span>Tank pressure</span>}
          {found.series.route && <span>Route</span>}
        </p>
      )}
      {(message || state === "added") && <p>{message ?? "Added."}</p>}
    </li>
  );
}

/** The dive as the log keeps it, with its files compressed. */
async function packDive(id: string, { source, series, original }: Found): Promise<SavedDive> {
  const files = {
    original: await pack(original),
    ...(Object.keys(series).length > 0 && { series: await pack(JSON.stringify(series)) }),
  };
  const sources = [{ ...source, id: crypto.randomUUID(), files }];
  return { id, version: 1, fields: {}, sources };
}
