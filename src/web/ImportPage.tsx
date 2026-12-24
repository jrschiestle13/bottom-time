import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "wouter";
import { type SavedDive, savedDiveSchema } from "../core/backup";
import { formatDate } from "../core/dates";
import { countDives } from "../core/dive";
import { readFile } from "../core/read";
import {
  carriersOf,
  type Found,
  importOf,
  type Series,
  sourceName,
  withOthers,
} from "../core/source";
import { format } from "../core/units";
import { addDives, hasOtherReadings, replaceImport } from "./api";
import { pack } from "./pack";
import "./ImportPage.css";
import { LoadProblem } from "./LoadProblem";
import { messageOf, useClearOnceBack, useLog } from "./log";
import { forgetShared, readOnce, readShared } from "./offline";
import { UnitsSwitch, useUnits } from "./units";

interface Item {
  /** The dive's id once it is added. Made now, so that trying again after a lost answer is safe. */
  id: string;
  fileName: string;
  found?: Found;
  /** Waiting to be added, added, brought up to date, not wanted, or not possible to add. */
  state: "new" | "added" | "updated" | "left out" | "skipped";
  /** The import in the log that this file takes the place of. */
  replaces?: string;
  /** Why it isn't going to be added. */
  message?: string;
  /** Where its file waits on this device, if it was shared from another app. */
  shared?: string;
}

/** Many times the longest dive. Reading something larger could freeze the page. */
const MAX_FILE_BYTES = 50_000_000;
const ALREADY = "Already in your log.";
const LOOKING = "Looking in your log…";
const OUTDATED = "Already in your log. This file has changes. What you typed stays.";
const LACKING = "Already in your log. This file has changes, and lacks some of what is there now.";

const listed = (...parts: (string | 0)[]) => parts.filter(Boolean).join(", ");

/** Whether the server would take it. */
const fits = (dive: SavedDive) => savedDiveSchema.safeParse(dive).success;

/** What is in one file. `seen` has the names of the dives that are listed already, and gets the new ones. */
async function readItems(file: File, path: string | undefined, seen: Set<string>): Promise<Item[]> {
  const item = () => ({
    id: crypto.randomUUID(),
    fileName: file.name,
    ...(path && { shared: path }),
  });
  const skipped = (message: string): Item[] => [{ ...item(), state: "skipped", message }];
  if (file.size > MAX_FILE_BYTES) return skipped("This file is too large to be a dive.");
  const text = await file.text().catch(() => undefined);
  if (text === undefined) return skipped("This file couldn't be opened.");
  const result = readFile(text, path !== undefined);
  if ("problem" in result) return skipped(result.problem);
  return result.found.map((found): Item => {
    const name = sourceName(found.source);
    if (seen.has(name)) {
      const message = "The same dive as another one here.";
      return { ...item(), found, state: "skipped", message };
    }
    seen.add(name);
    return { ...item(), found, state: "new" };
  });
}

export function ImportPage() {
  const { dives, problem, isLoggedOut, copyFrom, ready, reload } = useLog();
  const [items, setItems] = useState<Item[]>([]);
  const [failure, setFailure] = useState<string>();
  useClearOnceBack(setFailure);
  /** Whether something in the files that belongs to no dive was too large to keep. */
  const [lost, setLost] = useState(false);
  /** Whether some of what was shared couldn't be taken. */
  const [wasTooMuch, setWasTooMuch] = useState(false);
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

  const logged = dives?.flatMap(({ stored }) => stored.sources) ?? [];
  /** For imports that are the same otherwise, whether their readings over time are too. */
  const [readings, setReadings] = useState<Record<string, "same" | "other">>({});
  const toCompare: { id: string; series: Series }[] = [];
  const taken = new Set<string>();
  // Checked while showing, because the log may arrive after the files.
  const shown = items.map((item): Item => {
    const { found, state } = item;
    if (!found || (state !== "new" && state !== "left out")) return item;
    const free = logged.filter(({ id }) => !taken.has(id));
    const before = importOf(found, free);
    if (!before) return item;
    taken.add(before.id);
    if (before.isCurrent) {
      const isKnown = Object.keys(found.series).length === 0 || readings[before.id];
      if (!isKnown) toCompare.push({ id: before.id, series: found.series });
      if (!isKnown || isKnown === true || isKnown === "same") {
        return { ...item, state: "skipped", message: isKnown ? ALREADY : LOOKING };
      }
    }
    return { ...item, replaces: before.id, message: before.lacksSome ? LACKING : OUTDATED };
  });
  const [next] = toCompare;
  // biome-ignore lint/correctness/useExhaustiveDependencies: one after another, each once
  useEffect(() => {
    if (!next) return;
    const know = (isOther: boolean) =>
      setReadings((all) => ({ ...all, [next.id]: isOther ? "other" : "same" }));
    // Without an answer there is nothing to offer.
    hasOtherReadings(next.id, next.series).then(know, () => know(false));
  }, [next?.id]);
  const waiting = shown.filter(({ state }) => state === "new");
  const toUpdate = waiting.filter(({ replaces }) => replaces).length;
  const toAdd = waiting.length - toUpdate;

  const choose = async (files: { file: File; path?: string }[]) => {
    setBusy(true);
    setFailure(undefined);
    // Chosen by hand, as the message asks.
    if (files.some(({ path }) => !path)) setWasTooMuch(false);
    // One that is done with may have changed since.
    const listed = shown.filter(({ state }) => state === "new" || state === "left out");
    const seen = new Set(listed.flatMap(({ found }) => (found ? sourceName(found.source) : [])));
    for (const { file, path } of files) {
      const show = async () => {
        const read = await readItems(file, path, seen);
        // Each one shows as soon as it is read, so that a slow one doesn't hide the others.
        setItems((all) => [...all, ...read]);
        await new Promise((done) => setTimeout(done));
      };
      await (path ? readOnce(path, show) : show());
    }
    setBusy(false);
  };

  // From another app's share menu, by way of the service worker. Also what is left from before.
  const [params, setParams] = useSearchParams();
  const [nothingCame, setNothingCame] = useState(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: once, when the page opens
  useEffect(() => {
    let isGone = false;
    const wasShared = params.has("shared");
    setWasTooMuch(params.has("toomuch"));
    // So that reloading the page doesn't say again that nothing came.
    if (wasShared) setParams({}, { replace: true });
    readShared().then((files) => {
      if (isGone) return;
      setNothingCame(wasShared && files.length === 0);
      if (files.length > 0) choose(files);
    });
    return () => {
      isGone = true;
    };
  }, []);

  // A shared file goes once nothing in it is waiting to be added.
  useEffect(() => {
    const files = new Set(shown.flatMap(({ shared }) => shared ?? []));
    for (const { shared, state, message } of shown) {
      // An old copy can't tell what is in the log.
      const isUnsure = (copyFrom && message === ALREADY) || message === LOOKING;
      if (shared && (state === "new" || isUnsure)) files.delete(shared);
    }
    for (const path of files) forgetShared(path);
  });

  const mark = (id: string, change: Partial<Item>) =>
    setItems((all) => all.map((item) => (item.id === id ? { ...item, ...change } : item)));

  /** Leaves a dive out, or takes it back in. */
  const toggle = (id: string) => {
    const isOut = items.find((item) => item.id === id)?.state === "left out";
    mark(id, { state: isOut ? "new" : "left out" });
    // With nothing left to add, why adding failed no longer matters.
    if (!isOut && waiting.length === 1) setFailure(undefined);
  };

  const add = async () => {
    setBusy(true);
    pressed.current = true;
    setFailure(undefined);
    setLost(false);
    try {
      await ready();
    } catch (error) {
      setFailure(messageOf(error));
      setBusy(false);
      return;
    }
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
      for (const { id, replaces } of waiting) {
        const [source] = packed.get(id)?.sources ?? [];
        if (!replaces || !source) continue;
        await replaceImport(replaces, source);
        packed.delete(id);
        mark(id, { state: "updated" });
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
      setBusy(false);
      // What arrived may be more than what was heard back.
      reload();
      return;
    }
    await reload();
    setBusy(false);
  };

  const added = shown.filter(({ state }) => state === "added").length;
  const updated = shown.filter(({ state }) => state === "updated").length;
  const left = shown.filter(({ state }) => ["left out", "skipped"].includes(state)).length;
  const skipped = left > 0 ? `, ${left} skipped` : "";
  const isFailing = failure && waiting.length > 0 && (!problem || isLoggedOut);
  let summary = "Nothing to add.";
  if (busy) summary = "Working…";
  else if ((waiting.length > 0 && !dives && !problem) || next) summary = LOOKING;
  else if (waiting.length > 0)
    summary = `${listed(toAdd && `${countDives(toAdd)} to add`, toUpdate && `${countDives(toUpdate)} to update`)}${skipped}.`;
  else if (added + updated > 0)
    summary = `${listed(added && `${countDives(added)} added`, updated && `${countDives(updated)} updated`)}${skipped}.`;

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
          if (!busy) choose([...event.dataTransfer.files].map((file) => ({ file })));
        }}
      >
        <p>
          Choose or drop JSON files from the Suunto app, or the file that the SSI export script
          saved. You see what is in them before anything changes.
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
            choose(files.map((file) => ({ file })));
          }}
        />
        {busy && shown.length === 0 && <p role="status">Reading…</p>}
        {wasTooMuch && (
          <p role="alert">
            Some of what was shared was too large, or too much at once. Save those files, and choose
            them here.
          </p>
        )}
        {nothingCame && !wasTooMuch && shown.length === 0 && (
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
          {isFailing && (
            <p role="alert" className="import-line">
              {failure} What isn't done yet is still listed here.
            </p>
          )}
          {lost && !isFailing && (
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
                {toUpdate === 0
                  ? `Add ${countDives(toAdd)}`
                  : toAdd === 0
                    ? `Update ${countDives(toUpdate)}`
                    : `Add ${toAdd} and update ${countDives(toUpdate)}`}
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
              <Row key={item.id} item={item} toggle={busy ? undefined : toggle} />
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function Row({ item, toggle }: { item: Item; toggle?: (id: string) => void }) {
  const { id, fileName, found, state, message } = item;
  const [units] = useUnits();
  const fields = found?.source.fields;
  const { date, entryTime, maxDepthMeters: depth, durationSeconds: duration } = fields ?? {};
  const { minWaterTempCelsius: cold, siteName, diveNumber } = fields ?? {};
  const numbered = diveNumber === undefined ? undefined : `Dive ${diveNumber}`;
  const when = date && [formatDate(date), entryTime].filter(Boolean).join(", ");
  const name = siteName ?? when ?? numbered ?? fileName;
  const extras = [
    found?.series.tankBar && "tank pressure",
    found?.series.route && "the route you swam",
  ].filter(Boolean);
  const canLeaveOut = state === "new" || state === "left out";
  const outcome = state === "added" ? "Added." : state === "updated" ? "Updated." : message;
  return (
    <li className={["left out", "skipped"].includes(state) ? "import-skipped" : ""}>
      <h2>{name}</h2>
      {found && (
        <div className="import-about">
          <div>
            <p>
              {siteName && <span>{when ?? "No date"}</span>}
              <span>{depth === undefined ? "No depth" : format(depth, "depth", units)}</span>
              <span>
                {duration === undefined ? "No dive time" : format(duration, "duration", units)}
              </span>
              {cold !== undefined && <span>{format(cold, "temperature", units)}</span>}
            </p>
            {extras.length > 0 && <p className="import-extras">With {extras.join(" and ")}.</p>}
          </div>
          {canLeaveOut && (
            <button
              type="button"
              className="import-leave"
              aria-disabled={!toggle}
              onClick={() => toggle?.(id)}
            >
              {state === "new" ? "Leave out" : "Put back"}
              <span className="visually-hidden"> {name}</span>
            </button>
          )}
        </div>
      )}
      {outcome && <p className="import-outcome">{outcome}</p>}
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
