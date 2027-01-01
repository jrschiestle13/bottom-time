import { useEffect, useRef, useState } from "react";
import { Link, useSearchParams } from "wouter";
import { type SavedDive, savedDiveSchema } from "../core/backup";
import { formatDate } from "../core/dates";
import { countDives } from "../core/dive";
import { readFile } from "../core/read";
import { isByTime, matchImports } from "../core/reimport";
import { carriersOf, type Found, type Source, sourceName, withOthers } from "../core/source";
import { format } from "../core/units";
import { addDives, compareReadings, hasReadings, replaceImport } from "./api";
import type { PageProps } from "./DiveForm";
import { pack } from "./pack";
import "./ImportPage.css";
import { LoadProblem } from "./LoadProblem";
import { messageOf, useClearOnceBack, useLog } from "./log";
import { gain, Tally } from "./motion/Tally";
import { forgetShared, readOnce, readShared } from "./offline";
import { PlaceSuggestion } from "./PlaceSuggestion";
import { UnitsSwitch, useUnits } from "./units";

interface Item {
  /** The dive's id once it is added. Made now, so that trying again after a lost answer is safe. */
  id: string;
  fileName: string;
  found?: Found;
  /** Waiting to be added, added, brought up to date, not wanted, or not possible to add. */
  state: "new" | "added" | "updated" | "left out" | "skipped";
  /** What it said when it was left out or put back by hand. If it asks something else since, it is to be decided anew. */
  decidedOn?: string;
  /** Left out by the app, which asks what to do about it. */
  isAsked?: boolean;
  /** The import in the log that this file takes the place of. */
  replaces?: string;
  /** Why it isn't going to be added, or what adding it would do. */
  message?: string;
  /** Where its file waits on this device, if it was shared from another app. */
  shared?: string;
}

/** Many times the longest dive. Reading something larger could freeze the page. */
const MAX_FILE_BYTES = 50_000_000;
const ALREADY = "Already in your log.";
const TAKEN =
  "Not added. Your log has a dive that may be this one. If it is a different one, add it by hand.";
const LOOKING = "Looking in your log…";
const OUTDATED = "Already in your log. This file has changes. What you typed stays.";
const LOSS = "This file lacks some of what is there now, and updating would lose that.";
const LACKING = `Already in your log, with changes. ${LOSS}`;
const UNSURE =
  "Your log has an older import from SSI that may be this dive. Add this only if it's a different one.";
const DOUBTFUL =
  "Your log has a dive at this time, but not enough agrees to tell if it is the same one. Update it only if it is.";
const FAILED =
  "Already in your log, but its readings couldn't be compared, so updating may lose some. Choose the file again to try once more.";

type Comparison = "same" | "other" | "lacking" | "failed";
/** Whether there is still something to decide about it. */
const isOpen = (state: Item["state"]) => state === "new" || state === "left out";

const hasFailed = ({ message }: Item) => message?.startsWith(FAILED);

const inOneLine = (...parts: (string | 0)[]) => parts.filter(Boolean).join(", ");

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

export function ImportPage({ setUnsaved }: PageProps) {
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
  /** Gone once this page is left, even while it is still adding. */
  const actions = useRef<HTMLDivElement>(null);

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

  // What was just replaced stays in the log until that is loaded again, and must not be taken for another dive's.
  const gone = new Set(
    items.flatMap(({ state, replaces }) => (state === "updated" && replaces) || []),
  );
  const logged =
    dives?.flatMap(({ stored }) => stored.sources.filter(({ id }) => !gone.has(id))) ?? [];
  const matches = matchImports(
    items.flatMap(({ found, state }) => (found && isOpen(state) ? found : [])),
    logged,
  );
  /** For each item and its import in the log, how the readings over time there compare with the file's. */
  const [readings, setReadings] = useState<Record<string, Comparison>>({});
  const toCompare: { pair: string; before: Source; found: Found }[] = [];
  // Checked while showing, because the log may arrive after the files.
  const shown = items.map((item): Item => {
    const { id, found, state } = item;
    // It got there, and only the answer was lost.
    if (item.message === TAKEN && dives?.some(({ stored }) => stored.id === id))
      return { ...item, message: ALREADY };
    const match = found && matches.get(found);
    if (!match) return item;
    /** Only done if asked for, since it may not be what is wanted. */
    const inDoubt = (change: { message: string; replaces?: string }): Item => {
      // A no by hand stays a no.
      const isAsked = state !== "left out" && item.decidedOn !== change.message;
      return { ...item, ...change, isAsked, state: isAsked ? "left out" : state };
    };
    if (match === "unsure") return inDoubt({ message: UNSURE });
    const { before, isCurrent, isDoubtful, lacksSome } = match;
    // With the import's id too, since an update gives it another.
    const pair = `${id} ${before.id}`;
    const compared = hasReadings(before) ? readings[pair] : "same";
    if (!compared) {
      toCompare.push({ pair, before, found });
      return { ...item, state: "skipped", message: LOOKING };
    }
    if (isCurrent && compared === "same") return { ...item, state: "skipped", message: ALREADY };
    const replaces = before.id;
    const losesSome = lacksSome || compared === "lacking";
    const loss = losesSome ? ` ${LOSS}` : "";
    if (isDoubtful) return inDoubt({ replaces, message: DOUBTFUL + loss });
    if (compared === "failed") return inDoubt({ replaces, message: FAILED + loss });
    if (losesSome) return inDoubt({ replaces, message: LACKING });
    // It was to be added as another dive, which is not a yes to updating this one.
    if (item.decidedOn === UNSURE) return inDoubt({ replaces, message: OUTDATED });
    return { ...item, replaces, message: OUTDATED };
  });
  const [next] = toCompare;
  // biome-ignore lint/correctness/useExhaustiveDependencies: one after another, each once
  useEffect(() => {
    if (!next) return;
    const know = (comparison: Comparison) =>
      setReadings((all) => ({ ...all, [next.pair]: comparison }));
    compareReadings(next.before.id, next.found.series).then(know, () => know("failed"));
  }, [next?.pair]);
  const waiting = shown.filter(({ state }) => state === "new");
  const toUpdate = waiting.filter(({ replaces }) => replaces).length;
  const toAdd = waiting.length - toUpdate;

  // Leaving would drop what was chosen here.
  const isDone =
    waiting.length === 0 && shown.some(({ state }) => ["added", "updated"].includes(state));
  const wouldLose = (busy && !isDone) || waiting.some(({ shared }) => !shared);
  useEffect(() => {
    if (!wouldLose) return;
    setUnsaved(busy ? "Leave before this is done?" : "Leave without importing what you chose?");
    return () => setUnsaved(undefined);
  }, [wouldLose, busy, setUnsaved]);

  const choose = async (files: { file: File; path?: string }[]) => {
    setBusy(true);
    setFailure(undefined);
    // Chosen by hand, as the message asks.
    if (files.some(({ path }) => !path)) setWasTooMuch(false);
    const seen = new Set<string>();
    // What is done with can be chosen again, in another file that says more. So can what is to be tried again.
    const replaceable = new Set<string>();
    for (const item of shown) {
      const { found, state } = item;
      if (!found) continue;
      const isWaiting = state === "new" || (state === "left out" && !item.isAsked);
      const canStay = isWaiting && !hasFailed(item);
      (canStay ? seen : replaceable).add(sourceName(found.source));
    }
    // It can also be listed again as the same as another one.
    for (const name of seen) replaceable.delete(name);
    for (const { file, path } of files) {
      const show = async () => {
        const read = await readItems(file, path, seen);
        // Each one shows as soon as it is read, so that a slow one doesn't hide the others.
        const replaced = new Set<string>();
        for (const { found } of read) {
          const name = found && sourceName(found.source);
          // Only once, or a second file with the same dive would take the place of the first.
          if (name && replaceable.delete(name)) replaced.add(name);
        }
        const isReplaced = ({ found }: Item) => found && replaced.has(sourceName(found.source));
        setItems((all) => [...all.filter((item) => !isReplaced(item)), ...read]);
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
    for (const item of shown) {
      const { shared, state, message, isAsked } = item;
      // An old copy can't tell what is in the log.
      const isUnsure = (copyFrom && message === ALREADY) || message === LOOKING || isAsked;
      if (shared && (state === "new" || isUnsure)) files.delete(shared);
    }
    for (const path of files) forgetShared(path);
  });

  const mark = (id: string, change: Partial<Item>) =>
    setItems((all) => all.map((item) => (item.id === id ? { ...item, ...change } : item)));

  /** Leaves a dive out, or takes it back in. */
  const toggle = (id: string) => {
    const { state, message = "" } = shown.find((item) => item.id === id) ?? {};
    const isOut = state === "left out";
    mark(id, { state: isOut ? "new" : "left out", decidedOn: message });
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
    let isAnyAdded = false;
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
        mark(id, { state: "updated", replaces });
      }
      await addDives([...packed.values()], (sent, added) => {
        isAnyAdded ||= added.length > 0;
        setItems((all) =>
          all.map((item) => {
            if (added.includes(item.id)) return { ...item, state: "added" };
            if (!sent.includes(item.id)) return item;
            const isTaken = item.found && isByTime(item.found.source);
            return { ...item, state: "skipped", message: isTaken ? TAKEN : ALREADY };
          }),
        );
      });
    } catch (error) {
      setFailure(messageOf(error));
      setBusy(false);
      // What arrived may be more than what was heard back.
      reload();
      return;
    }
    if (dives && isAnyAdded && actions.current) gain(dives.length);
    await reload();
    setBusy(false);
  };

  const added = shown.filter(({ state }) => state === "added").length;
  const updated = shown.filter(({ state }) => state === "updated").length;
  // Left out by the app, which says why.
  const asked = shown.filter(({ isAsked }) => isAsked).length;
  const taken = shown.filter(({ message }) => message === TAKEN).length;
  const left =
    shown.filter(({ state }) => ["left out", "skipped"].includes(state)).length - asked - taken;
  const rest = [
    asked && `${asked} to decide`,
    taken && `${taken} not added`,
    left && `${left} skipped`,
  ];
  const isFailing = failure && waiting.length > 0 && (!problem || isLoggedOut);
  let summary = asked > 0 ? "Nothing to add yet. See below." : "Nothing to add.";
  if (taken > 0)
    summary = `${inOneLine(`${countDives(taken)} not added`, asked && `${asked} to decide`, left && `${left} skipped`)}. See below.`;
  if (busy) summary = "Working…";
  else if ((waiting.length > 0 && !dives && !problem) || next) summary = LOOKING;
  else if (waiting.length > 0)
    summary = `${inOneLine(toAdd && `${countDives(toAdd)} to add`, toUpdate && `${toAdd ? toUpdate : countDives(toUpdate)} to update`, ...rest)}.`;
  else if (added + updated > 0)
    summary = `${inOneLine(added && `${countDives(added)} added`, updated && `${added ? updated : countDives(updated)} updated`, ...rest)}.`;

  let buttonText = `Add ${toAdd} and update ${countDives(toUpdate)}`;
  if (next) buttonText = LOOKING;
  else if (toUpdate === 0) buttonText = `Add ${countDives(toAdd)}`;
  else if (toAdd === 0) buttonText = `Update ${countDives(toUpdate)}`;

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
            {/* A number stays with its word. */}
            <p role="status">{summary.replace(/(\d) /g, "$1\u00a0")}</p>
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
          {!busy && waiting.length === 0 && added > 0 && <Tally />}
          <div className="import-actions" ref={actions}>
            {waiting.length > 0 || next ? (
              <button
                type="button"
                className="button button-main"
                aria-disabled={busy || !dives || next !== undefined}
                onClick={() => {
                  if (!busy && dives && !next) add();
                }}
              >
                {buttonText}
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
          {!busy && waiting.length === 0 && added > 0 && (
            <PlaceSuggestion
              of={shown.flatMap((item) => (item.state === "added" ? item.id : []))}
            />
          )}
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
  const { id, fileName, found, state, message, replaces, isAsked } = item;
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
  let label = "Leave out";
  // Nobody answered that yet, so there is nothing to put back.
  if (state === "left out")
    label = !isAsked ? "Put back" : replaces ? "Update anyway" : "Add anyway";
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
              {label}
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
