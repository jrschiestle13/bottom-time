import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "wouter";
import { formatDate } from "../core/dates";
import type { Dive } from "../core/dive";
import { oldestFirst } from "../core/logbook";
import { diveAt, likelyShift, shift } from "../core/photo-times";
import { countPhotos, photosOf } from "../core/photos";
import type { PageProps } from "./DiveForm";
import { PhotoGrid } from "./DivePhotos";
import { LoadProblem } from "./LoadProblem";
import { messageOf, useLog } from "./log";
import "./PhotosPage.css";
import { PICTURES, prepare, type Ready } from "./pictures";

/** Every photo in the log, under its dive, and adding many at once. */
export function PhotosPage({ setUnsaved }: PageProps) {
  const { dives, photos, canKeepPhotos } = useLog();
  const newest = useMemo(() => oldestFirst(dives ?? []).toReversed(), [dives]);
  return (
    <>
      <title>Photos · Bottom Time</title>
      <h1 className="heading">Photos</h1>
      <LoadProblem />
      {dives && canKeepPhotos && <AddPhotos dives={newest} setUnsaved={setUnsaved} />}
      {dives && !canKeepPhotos && (
        <p className="photos-page">This Bottom Time has no storage for photos.</p>
      )}
      {newest.map((dive) => {
        const own = photosOf(dive, photos);
        if (own.length === 0) return null;
        return (
          <section key={dive.id} className="photos-page">
            <h2>
              <Link href={`/dives/${dive.id}`}>{nameOf(dive)}</Link>
            </h2>
            <PhotoGrid photos={own} />
          </section>
        );
      })}
    </>
  );
}

/** Such as "Karpata, 1 May 2026, 10:00". */
const nameOf = ({ siteName, date, entryTime }: Dive) =>
  [siteName ?? "Site not recorded", date ? formatDate(date) : "no date", entryTime]
    .filter(Boolean)
    .join(", ");

interface Chosen {
  ready: Ready;
  /** The small picture, to be shown before it is saved. */
  url: string;
  isLeftOut: boolean;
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
  if (hours === 0) return "Right";
  const minutes = hours % 1 === 0 ? "" : " 30 min";
  const whole = Math.trunc(Math.abs(hours));
  return `${[whole > 0 && `${whole} h`, minutes.trim()].filter(Boolean).join(" ")} ${hours > 0 ? "later" : "earlier"}`;
}

function AddPhotos({ dives, setUnsaved }: PageProps & { dives: Dive[] }) {
  const { photos, addPhoto } = useLog();
  const [chosen, setChosen] = useState<Chosen[]>([]);
  const [hours, setHours] = useState(0);
  /** Dives picked by hand, by group. */
  const [picked, setPicked] = useState<ReadonlyMap<string, string>>(new Map());
  const [message, setMessage] = useState<string>();
  const [busy, setBusy] = useState(false);
  const chooser = useRef<HTMLInputElement>(null);
  const isHere = useRef(false);
  const urls = useRef<string[]>([]);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
      for (const url of urls.current) URL.revokeObjectURL(url);
    };
  }, []);

  const wouldLose = busy || chosen.length > 0;
  useEffect(() => {
    if (!wouldLose) return;
    setUnsaved("Leave without adding the photos you chose?");
    return () => setUnsaved(undefined);
  }, [wouldLose, setUnsaved]);

  const timeOf = ({ ready }: Chosen) =>
    ready.photo.takenAt === undefined ? undefined : shift(ready.photo.takenAt, hours);
  const groups = groupUp(chosen, dives, timeOf, picked);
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

  const choose = async (files: File[]) => {
    setBusy(true);
    const known = new Set(
      [...photos, ...chosen.map(({ ready }) => ready.photo)].map(({ id }) => id),
    );
    const unread: string[] = [];
    let already = 0;
    for (const [index, file] of files.entries()) {
      setMessage(`Reading ${index + 1} of ${files.length}…`);
      const ready = await prepare(file).catch(() => undefined);
      if (!isHere.current) return;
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
      [
        already > 0 && `${countPhotos(already)} in your log or in this list already.`,
        unread.length > 0 && `Can't be opened as a photo: ${unread.join(", ")}.`,
      ]
        .filter(Boolean)
        .join(" "),
    );
    setBusy(false);
  };

  const add = async () => {
    setBusy(true);
    let added = 0;
    let stopped: string | undefined;
    try {
      for (const { dive, one } of toAdd) {
        setMessage(`Adding ${added + 1} of ${toAdd.length}…`);
        const takenAt = timeOf(one);
        const photo = { ...one.ready.photo, ...(takenAt && { takenAt }) };
        await addPhoto(dive.id, { ...one.ready, photo });
        added++;
        if (!isHere.current) return;
        setChosen((all) => all.filter((other) => other !== one));
      }
    } catch (error) {
      stopped = `${messageOf(error)} The rest is still here.`;
    }
    if (!isHere.current) return;
    if (!stopped) {
      // What was left out is done with. What has no dive yet stays.
      setChosen((all) => all.filter(({ isLeftOut }) => !isLeftOut));
    }
    setMessage([`Added ${countPhotos(added)}.`, stopped].filter(Boolean).join(" "));
    setBusy(false);
  };

  return (
    <div className="photos-page">
      <p>
        Choose photos of any of your dives. Their times say which dive each was taken on, and you
        see that before anything is added.
      </p>
      <div className="photos-add">
        <button
          type="button"
          className={`button ${toAdd.length === 0 ? "button-main" : ""}`}
          aria-disabled={busy}
          onClick={() => !busy && chooser.current?.click()}
        >
          {chosen.length === 0 ? "Choose photos" : "Choose more photos"}
        </button>
        <input
          ref={chooser}
          type="file"
          accept={PICTURES}
          multiple
          hidden
          aria-label="Photos to add"
          onChange={(event) => {
            const files = [...(event.target.files ?? [])];
            event.target.value = "";
            if (files.length > 0) choose(files);
          }}
        />
        {toAdd.length > 0 && (
          <button
            type="button"
            className="button button-main"
            aria-disabled={busy}
            onClick={() => !busy && add()}
          >
            Add {countPhotos(toAdd.length)}
          </button>
        )}
        <p role="status">
          {[message, !busy && homeless > 0 && `${countPhotos(homeless)} without a dive. See below.`]
            .filter(Boolean)
            .join(" ")}
        </p>
      </div>
      {chosen.some(({ ready }) => ready.photo.takenAt) && (
        <div className="photos-clock">
          <label>
            The camera's clock
            <select
              value={hours}
              disabled={busy}
              onChange={(event) => setHours(Number(event.target.value))}
            >
              {SHIFTS.map((one) => (
                <option key={one} value={one}>
                  {one === 0 ? "Right" : `Should be ${shiftText(one)}`}
                </option>
              ))}
            </select>
          </label>
          {suggested !== undefined && (
            <p>
              {`Set ${shiftText(suggested)}, more of these would be during a dive. `}
              <button type="button" className="photos-link" onClick={() => setHours(suggested)}>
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
            <select
              value={dive?.id ?? ""}
              disabled={busy}
              onChange={(event) => setPicked(new Map(picked).set(key, event.target.value))}
            >
              <option value="">None yet</option>
              {dives.map((one) => (
                <option key={one.id} value={one.id}>
                  {nameOf(one)}
                </option>
              ))}
            </select>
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
                    <span>{one.isLeftOut ? "Left out" : (time?.slice(11, 16) ?? "No time")}</span>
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
  timeOf: (one: Chosen) => string | undefined,
  picked: ReadonlyMap<string, string>,
): Group[] {
  const groups = new Map<string, Group>();
  const inOrder = chosen
    .map((one) => ({ one, time: timeOf(one) }))
    .toSorted((a, b) => (a.time ?? "9999").localeCompare(b.time ?? "9999"));
  for (const { one, time } of inOrder) {
    const found = time ? diveAt(time, dives) : undefined;
    const day = time?.slice(0, 10);
    const key = found ? `dive ${found.id}` : (day ?? "no time");
    let title = "No time recorded";
    if (found) title = found.siteName ?? "Site not recorded";
    else if (day) title = `${formatDate(day)}, not during a dive`;
    const byHand = picked.get(key);
    const dive = byHand === undefined ? found : dives.find(({ id }) => id === byHand);
    const group = groups.get(key) ?? { key, title, dive, photos: [] };
    group.photos.push(one);
    groups.set(key, group);
  }
  return [...groups.values()];
}
