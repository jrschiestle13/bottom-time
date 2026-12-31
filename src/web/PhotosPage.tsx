import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { formatDate } from "../core/dates";
import type { Dive } from "../core/dive";
import { oldestFirst } from "../core/logbook";
import { finderIn, likelyShift, shift } from "../core/photo-times";
import { countPhotos, photosOf } from "../core/photos";
import { ApiError, NotGiven } from "./api";
import type { PageProps } from "./DiveForm";
import { PhotoChooser, PhotoGrid } from "./DivePhotos";
import { titleOf } from "./facts";
import { GooglePhotos } from "./GooglePhotos";
import { LoadProblem } from "./LoadProblem";
import { messageOf, useLog } from "./log";
import "./PhotosPage.css";
import type { Choice, Ready } from "./pictures";
import { andSay, useTurns } from "./turns";

/** Every photo in the log, under its dive, and adding many at once. */
export function PhotosPage({ setUnsaved }: PageProps) {
  const { dives, photos, canKeepPhotos } = useLog();
  const newest = useMemo(() => oldestFirst(dives ?? []).toReversed(), [dives]);
  return (
    <>
      <title>Photos · Bottom Time</title>
      <h1 className="heading">Photos</h1>
      <LoadProblem />
      {dives?.length === 0 && canKeepPhotos && (
        <p className="notice">
          Photos go with your dives, so add those first.
          <Link href="/dives/new" className="button button-main">
            Add dive
          </Link>
          <Link href="/import" className="button">
            Import dives
          </Link>
        </p>
      )}
      {dives && dives.length > 0 && canKeepPhotos && (
        <AddPhotos dives={newest} setUnsaved={setUnsaved} />
      )}
      {dives && !canKeepPhotos && (
        <p className="photos-page">This Bottom Time has no storage for photos.</p>
      )}
      {newest.map((dive) => {
        const own = photosOf(dive, photos);
        if (own.length === 0) return null;
        return (
          <section key={dive.id} className="photos-page">
            <h2>
              <Link href={`/dives/${dive.id}`}>{titleOf(dive)}</Link>
            </h2>
            <PhotoGrid photos={own} />
          </section>
        );
      })}
    </>
  );
}

interface Chosen {
  ready: Ready;
  /** The small picture, to be shown before it is saved. */
  url: string;
  isLeftOut: boolean;
  /**
   * The answer given by hand for a group: a dive, or an empty text for none. It holds for the photos that were in that
   * group, not for later ones.
   */
  picked?: { group: string; dive: string };
}

/** What goes to one dive, or needs to be told where. */
interface Group {
  key: string;
  title: string;
  dive: Dive | undefined;
  photos: Chosen[];
}

const SHIFTS = Array.from({ length: 57 }, (_, index) => index / 2 - 14);

/** Such as "5 h 30 min later". */
function shiftText(hours: number): string {
  const [whole, half] = [Math.trunc(Math.abs(hours)), hours % 1 !== 0];
  const long = [whole > 0 && `${whole} h`, half && "30 min"].filter(Boolean).join(" ");
  return `${long} ${hours > 0 ? "later" : "earlier"}`;
}

const withoutPick = ({ ready, url, isLeftOut }: Chosen): Chosen => ({ ready, url, isLeftOut });

const NO_DIVE = "Their dive isn't in your log anymore.";

function AddPhotos({ dives, setUnsaved }: PageProps & { dives: Dive[] }) {
  const { photos, addPhoto } = useLog();
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const [hours, setHours] = useState(0);
  const [message, setMessage] = useState<string>();
  /** Shown instead of the message, so that what is said meanwhile isn't lost. */
  const [progress, setProgress] = useState<string>();
  const busy = progress !== undefined;
  const clock = useRef<HTMLSelectElement>(null);
  const buttons = useRef<HTMLDivElement>(null);
  const isHere = useRef(false);
  const urls = useRef<string[]>([]);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
      for (const url of urls.current) URL.revokeObjectURL(url);
    };
  }, []);

  const wouldLose = busy || chosen.some(({ isLeftOut }) => !isLeftOut);
  useEffect(() => {
    if (!wouldLose) return;
    setUnsaved("Leave without adding the photos you chose?");
    return () => setUnsaved(undefined);
  }, [wouldLose, setUnsaved]);

  const timeOf = ({ ready }: Chosen) =>
    ready.photo.takenAt === undefined ? undefined : shift(ready.photo.takenAt, hours);
  const find = useMemo(() => finderIn(dives), [dives]);
  const groups = groupUp(chosen, dives, find, timeOf);
  const suggested = useMemo(() => {
    const times = chosen.flatMap(({ ready }) => ready.photo.takenAt ?? []);
    return hours === 0 && !busy ? likelyShift(times, dives) : undefined;
  }, [chosen, dives, hours, busy]);
  const toAdd = groups.flatMap(({ dive, photos: some }) =>
    dive ? some.filter(({ isLeftOut }) => !isLeftOut).map((one) => ({ dive, one })) : [],
  );
  const homeless = groups
    .filter(({ dive }) => !dive)
    .reduce((sum, { photos: some }) => sum + some.filter((one) => !one.isLeftOut).length, 0);

  /** Sorts them anew, so what was picked by hand for the groups before is no longer meant. */
  const correct = (to: number) => {
    setHours(to);
    setChosen((all) => all.map(withoutPick));
  };

  const choose = async (files: Choice[], hasWaited: boolean) => {
    if (!hasWaited) setMessage(undefined);
    const known = new Set(
      [...photos, ...chosen.map(({ ready }) => ready.photo)].map(({ id }) => id),
    );
    const unread: string[] = [];
    const missing: string[] = [];
    let already = 0;
    let stopped: string | undefined;
    for (const [index, file] of files.entries()) {
      if (!isHere.current) return;
      setProgress(`Reading ${index + 1} of ${files.length}…`);
      if (file.id && known.has(file.id)) {
        already++;
        continue;
      }
      let ready: Ready | undefined;
      try {
        ready = await file.open();
      } catch (error) {
        if (error instanceof NotGiven) {
          missing.push(file.name);
          continue;
        }
        // Such as no connection, so the next one can't be fetched either.
        if (error instanceof ApiError) stopped = `${error.message} Choose it and the rest again.`;
      }
      if (!isHere.current) return;
      if (stopped) break;
      if (!ready) unread.push(file.name);
      else if (known.has(ready.photo.id)) already++;
      else {
        known.add(ready.photo.id);
        const url = URL.createObjectURL(ready.small);
        urls.current.push(url);
        setChosen((all) => [...all, { ready, url, isLeftOut: false }]);
      }
    }
    setMessage(
      andSay([
        already > 0 && `${countPhotos(already)} in your log or in this list already.`,
        unread.length > 0 && `Can't be opened as a photo: ${unread.join(", ")}.`,
        missing.length > 0 &&
          `Couldn't be fetched from Google Photos: ${missing.join(", ")}. Try again.`,
        stopped,
      ]),
    );
    setProgress(undefined);
  };

  const takeTurn = useTurns(busy, choose);

  const add = async () => {
    setMessage(undefined);
    let added = 0;
    let stopped: string | undefined;
    const refused: string[] = [];
    /** Dives that were deleted on another device. Their photos stay, to go to another one. */
    const gone = new Set<string>();
    let done = 0;
    try {
      for (const { dive, one } of toAdd) {
        if (!isHere.current) return;
        setProgress(`Adding ${++done} of ${toAdd.length}…`);
        const takenAt = timeOf(one);
        const photo = { ...one.ready.photo, ...(takenAt && { takenAt }) };
        try {
          if (gone.has(dive.id)) {
            refused.push(NO_DIVE);
            continue;
          }
          await addPhoto(dive.id, { ...one.ready, photo });
          added++;
        } catch (error) {
          // Something about this one, such as that its dive was deleted on another device. The others can still go.
          const isOnlyThis =
            error instanceof ApiError && [400, 404, 409, 413].includes(error.status ?? 0);
          if (!isOnlyThis) throw error;
          if (error.status === 404) {
            gone.add(dive.id);
            refused.push(NO_DIVE);
            continue;
          }
          refused.push(error.message);
        }
        if (!isHere.current) return;
        setChosen((all) => all.filter((other) => other !== one));
      }
    } catch (error) {
      stopped = `${messageOf(error)} The rest is still here.`;
    }
    if (!isHere.current) return;
    if (!stopped) {
      // Those that were left out may go elsewhere. That some go to no dive yet still holds.
      setChosen((all) => all.map((one) => (one.picked?.dive ? withoutPick(one) : one)));
      // The button for adding goes away with the last of them.
      buttons.current?.querySelector("button")?.focus();
    }
    const why = [...new Set(refused)].join(" ");
    const not = refused.length > 0 && `${countPhotos(refused.length)} not added. ${why}`;
    setMessage(andSay([`Added ${countPhotos(added)}.`, not, stopped]));
    setProgress(undefined);
  };

  return (
    <div className="photos-page">
      <p>
        Choose photos of any of your dives. Their times say which dive each was taken on, and you
        see that before anything is added. Press one to leave it out.
      </p>
      <div className="photos-add" ref={buttons}>
        <PhotoChooser busy={busy} isMain={toAdd.length === 0} onChoose={takeTurn}>
          {chosen.length === 0 ? "Choose photos" : "Choose more photos"}
        </PhotoChooser>
        <GooglePhotos busy={busy} say={setMessage} onChoose={takeTurn} />
        {toAdd.length > 0 && (
          <button
            type="button"
            className="button button-main"
            aria-disabled={busy}
            onClick={() => !busy && add()}
          >
            {busy ? "Adding…" : `Add ${countPhotos(toAdd.length)}`}
          </button>
        )}
        <p role="status">
          {[
            progress ?? message,
            !busy && homeless > 0 && `${countPhotos(homeless)} without a dive. See below.`,
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      </div>
      {chosen.some(({ ready }) => ready.photo.takenAt) && (
        <div className="photos-clock">
          <label>
            The camera's clock
            <span className="select">
              <select
                ref={clock}
                value={hours}
                disabled={busy}
                onChange={(event) => correct(Number(event.target.value))}
              >
                {SHIFTS.map((one) => (
                  <option key={one} value={one}>
                    {one === 0 ? "Right" : `Should be ${shiftText(one)}`}
                  </option>
                ))}
              </select>
            </span>
          </label>
          {suggested !== undefined && (
            <p>
              {`Set ${shiftText(suggested)}, more of these would fit a dive. `}
              <button
                type="button"
                className="photos-link"
                onClick={() => {
                  correct(suggested);
                  // This button is gone now.
                  clock.current?.focus();
                }}
              >
                Correct the clock
              </button>
            </p>
          )}
        </div>
      )}
      {groups.map(({ key, title, dive, photos: some }) => (
        <section key={key} className="photos-group">
          <h2>{title}</h2>
          <label>
            Dive
            <span className="select">
              <select
                aria-label={`Dive for: ${title}`}
                value={dive?.id ?? ""}
                disabled={busy}
                onChange={(event) => {
                  const picked = { group: key, dive: event.target.value };
                  setChosen((all) =>
                    all.map((one) => (some.includes(one) ? { ...one, picked } : one)),
                  );
                }}
              >
                <option value="">None yet</option>
                {dives.map((one) => (
                  <option key={one.id} value={one.id}>
                    {titleOf(one)}
                  </option>
                ))}
              </select>
            </span>
          </label>
          <ul className="photo-grid">
            {some.map((one) => {
              const time = timeOf(one);
              return (
                <li key={one.ready.photo.id}>
                  <button
                    type="button"
                    aria-pressed={!one.isLeftOut}
                    aria-disabled={busy}
                    onClick={() => {
                      if (busy) return;
                      setChosen((all) =>
                        all.map((other) =>
                          other === one ? { ...one, isLeftOut: !one.isLeftOut } : other,
                        ),
                      );
                    }}
                  >
                    <img src={one.url} alt="" />
                    <span>
                      {time?.slice(11, 16) ?? "No time"}
                      {one.isLeftOut && ", left out"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** Puts photos together that go to the same dive, or that need the same answer. The first taken comes first. */
function groupUp(
  chosen: Chosen[],
  dives: Dive[],
  find: ReturnType<typeof finderIn>,
  timeOf: (one: Chosen) => string | undefined,
): Group[] {
  const groups = new Map<string, Group>();
  const inOrder = chosen
    .map((one) => ({ one, time: timeOf(one) }))
    .toSorted((a, b) => (a.time ?? "9999").localeCompare(b.time ?? "9999"));
  for (const { one, time } of inOrder) {
    const found = time ? find(time)?.dive : undefined;
    const day = time?.slice(0, 10);
    const { picked } = one;
    const place = picked ? `picked ${picked.group}` : (found?.id ?? day ?? "no time");
    const dive = picked === undefined ? found : dives.find(({ id }) => id === picked.dive);
    let title = "No time recorded";
    if (dive) title = titleOf(dive);
    else if (found) title = "No dive chosen";
    else if (day) title = `${formatDate(day)}, not during a dive`;
    const group = groups.get(place) ?? {
      key: picked?.group ?? one.ready.photo.id,
      title,
      dive,
      photos: [],
    };
    group.photos.push(one);
    groups.set(place, group);
  }
  return [...groups.values()];
}
