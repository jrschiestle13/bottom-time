import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "wouter";
import { type SavedDive, savedDiveSchema } from "../core/backup";
import { formatDate } from "../core/dates";
import { countDives } from "../core/dive";
import { readFile } from "../core/read";
import { carriersOf, type Found, sourceName, withOthers } from "../core/source";
import { format } from "../core/units";
import { addDives } from "./api";
import { pack } from "./pack";
import "./ImportPage.css";
import { LoadProblem } from "./LoadProblem";
import { messageOf, useLog } from "./log";
import { takeShared } from "./offline";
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

/** Many times the longest dive. Reading something larger could freeze the page. */
const MAX_FILE_BYTES = 50_000_000;
const ALREADY = "Already in your log.";

/** Whether the server would take it. */
const fits = (dive: SavedDive) => savedDiveSchema.safeParse(dive).success;

export function ImportPage() {
  const { dives, problem, reload } = useLog();
  const [items, setItems] = useState<Item[]>([]);
  const [failure, setFailure] = useState<string>();
  /** Whether something in the files that belongs to no dive was too large to keep. */
  const [lost, setLost] = useState(false);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  const pressed = useRef(false);

  // A file dropped beside the box would open in place of the app.
  useEffect(() => {
    const stay = (event: DragEvent) => event.preventDefault();
    window.addEventListener("dragover", stay);
    window.addEventListener("drop", stay);
    return () => {
      window.removeEventListener("dragover", stay);
      window.removeEventListener("drop", stay);
    };
  }, []);

  const logged = new Set(dives?.flatMap(({ stored }) => stored.sources.map(sourceName)));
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
      const result =
        file.size > MAX_FILE_BYTES
          ? { problem: "This file is too large to be a dive." }
          : await file.text().then(readFile, () => ({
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

  // From another app's share menu, by way of the service worker.
  const [params, setParams] = useSearchParams();
  const wasShared = params.has("shared");
  const [nothingCame, setNothingCame] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: only when something was shared
  useEffect(() => {
    if (!wasShared) return;
    // So that reloading the page doesn't look for it again.
    setParams({}, { replace: true });
    takeShared().then((files) => {
      setNothingCame(files.length === 0);
      if (files.length > 0) choose(files);
    });
  }, [wasShared]);

  const mark = (id: string, change: Partial<Item>) =>
    setItems((all) => all.map((item) => (item.id === id ? { ...item, ...change } : item)));

  const add = async () => {
    setBusy(true);
    pressed.current = true;
    setFailure(undefined);
    setLost(false);
    try {
      const packed = new Map<string, SavedDive>();
      const adding = waiting.flatMap(({ id, found }) => (found ? [{ ...found, id }] : []));
      for (const found of adding) {
        const dive = await packDive(found.id, found);
        // The server would refuse it, and the others with it.
        if (fits(dive)) packed.set(found.id, dive);
        else {
          const message = "There is too much in this dive to add it.";
          mark(found.id, { state: "skipped", message });
        }
      }
      for (const found of carriersOf(adding.filter(({ id }) => packed.has(id)))) {
        const dive = await packDive(found.id, { ...found, original: withOthers(found) });
        if (fits(dive)) packed.set(found.id, dive);
        else setLost(true);
      }
      await addDives([...packed.values()], (sent, added) =>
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
  const left = shown.filter(({ state }) => state === "skipped").length;
  const skipped = left > 0 ? `, ${left} skipped` : "";
  let summary = "Nothing to add.";
  if (busy) summary = "Working…";
  else if (waiting.length > 0 && !dives && !problem) summary = "Looking in your log…";
  else if (waiting.length > 0) summary = `${countDives(waiting.length)} to add${skipped}.`;
  else if (added > 0) summary = `Added ${countDives(added)}${skipped}.`;

  return (
    <>
      <title>Import · Bottom Time</title>
      <h1 className="heading">Import</h1>
      <LoadProblem />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: dropping is extra; the button does the same */}
      <div
        className={`import-choose ${over ? "import-over" : ""}`}
        onDragOver={(event) => {
          event.preventDefault();
          setOver(true);
        }}
        onDragLeave={(event) => {
          // Moving over the text inside is not leaving.
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setOver(false);
        }}
        onDrop={(event) => {
          event.preventDefault();
          setOver(false);
          if (!busy) choose([...event.dataTransfer.files]);
        }}
      >
        <p>
          Choose or drop JSON files from the Suunto app, or the file that the SSI export script
          saved. You see what is in them before anything is added.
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
        {busy && shown.length === 0 && <p role="status">Reading…</p>}
        {nothingCame && shown.length === 0 && (
          <p role="alert">
            Nothing arrived. Share the dive's JSON file, or save it first and choose it here.
          </p>
        )}
      </div>

      {shown.length > 0 && (
        <>
          <div className="import-line">
            <p role="status">{summary}</p>
            <UnitsSwitch />
          </div>
          {failure && !problem && (
            <p role="alert" className="import-line">
              {failure} What isn't added yet is still listed here.
            </p>
          )}
          {lost && !failure && (
            <p role="alert" className="import-line">
              The files also hold details that belong to no dive. Those were too large to keep. The
              app doesn't show such details anywhere yet.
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
                Add {countDives(waiting.length)}
              </button>
            ) : (
              <Link
                href="/dives"
                className="button button-main"
                // Takes the place of the button that was just pressed, and so its focus, unless
                // that has moved on in the meantime.
                ref={(link: HTMLAnchorElement | null) => {
                  if (link && pressed.current && document.activeElement === document.body) {
                    link.focus();
                  }
                  if (link) pressed.current = false;
                }}
              >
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
  const { minWaterTempCelsius: cold, siteName, diveNumber } = fields ?? {};
  const numbered = diveNumber === undefined ? undefined : `Dive ${diveNumber}`;
  const when = date && [formatDate(date), entryTime].filter(Boolean).join(", ");
  const extras = [
    found?.series.tankBar && "tank pressure",
    found?.series.route && "the route you swam",
  ].filter(Boolean);
  return (
    <li className={state === "skipped" ? "import-skipped" : ""}>
      <h2>{siteName ?? when ?? numbered ?? fileName}</h2>
      {found && (
        <p>
          {siteName && <span>{when ?? "No date"}</span>}
          <span>{depth === undefined ? "No depth" : format(depth, "depth", units)}</span>
          <span>
            {duration === undefined ? "No dive time" : format(duration, "duration", units)}
          </span>
          {cold !== undefined && <span>{format(cold, "temperature", units)}</span>}
        </p>
      )}
      {extras.length > 0 && <p className="import-extras">With {extras.join(" and ")}.</p>}
      {(message || state === "added") && <p className="import-outcome">{message ?? "Added."}</p>}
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
