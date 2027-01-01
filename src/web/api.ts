import { inPieces, type SavedDive } from "../core/backup";
import type { Dive, DiveFields } from "../core/dive";
import type { Answer, Key } from "../core/google-photos";
import type { Regroup } from "../core/match";
import { type Photo, type PhotoSize, photoHead } from "../core/photos";
import type { PlaceGroup } from "../core/place-groups";
import { hasLine } from "../core/profile";
import { lacks } from "../core/reimport";
import {
  alsoDifferent,
  type Series,
  type Source,
  type SourceFiles,
  type StoredDive,
  same,
  seriesSchema,
  toDive,
  typedFrom,
} from "../core/source";
import { ssiSiteOf } from "../core/ssi";
import type { TrainingEntry } from "../core/training";
import { keepReadings, readReadings } from "./offline";
import { unpack } from "./pack";

/** A problem with a message meant for the person using the app. */
export class ApiError extends Error {
  constructor(
    message: string,
    /** Set when the server refused, and not when it couldn't be reached. */
    readonly status?: number,
  ) {
    super(message);
  }
}

/** Sent to the window when the login has run out, so that every page can offer it, whatever was asked for. */
export const LOGGED_OUT = "logged-out";
export const LOGIN_RAN_OUT = "Your login has run out.";

/** Nobody answered. */
export class Unreachable extends ApiError {
  constructor() {
    super("Can't reach the log. Check your connection.");
  }
}

/** Google didn't give this one photo. Others may still come. */
export class NotGiven extends ApiError {}

/** Trying again doesn't help. */
export class DamagedReadings extends ApiError {}

/**
 * How long to wait while nothing comes, in milliseconds. A connection can be there and still bring nothing. A change
 * gets as long as a slow connection needs to send it.
 */
const patience = (body?: string | Blob) =>
  body === undefined ? 30_000 : 20_000 + (typeof body === "string" ? body.length : body.size) / 20;

/** Fetches a whole answer. What comes slowly isn't cut off, only what has stopped coming. */
async function fetchWhole(
  path: string,
  init: RequestInit & { body?: string | Blob },
  signal?: AbortSignal,
) {
  const stop = new AbortController();
  const giveUp = () => stop.abort();
  signal?.addEventListener("abort", giveUp);
  let timer = setTimeout(giveUp, patience(init.body));
  try {
    const response = await fetch(path, { ...init, signal: stop.signal });
    const reader = response.body?.getReader();
    const parts: Uint8Array<ArrayBuffer>[] = [];
    for (let part = await reader?.read(); part?.value; part = await reader?.read()) {
      parts.push(part.value);
      clearTimeout(timer);
      timer = setTimeout(giveUp, patience());
    }
    return { response, parts };
  } catch {
    throw new Unreachable();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", giveUp);
  }
}

async function send<T>(
  method: string,
  path: string,
  content?: unknown,
  signal?: AbortSignal,
): Promise<T> {
  const init = {
    method,
    // Our own server never sends anyone elsewhere. The login in front does.
    redirect: "manual" as const,
    ...(content !== undefined &&
      (content instanceof Blob
        ? { body: content, headers: { "Content-Type": "application/octet-stream" } }
        : {
            body: JSON.stringify(content),
            headers: { "Content-Type": "application/json" },
          })),
  };
  const { response, parts } = await fetchAnswer(`/api${path}`, init, signal);
  if (response.status === 204) return undefined as T;
  const answer = parse(await new Blob(parts).text());
  if (answer === undefined) throw new ApiError(NOT_PROPER, response.status);
  return answer as T;
}

const NOT_PROPER = "The log didn't answer properly. Try again in a moment.";

/** The same as `fetchWhole`, but refusals and a login that has run out are errors. */
async function fetchAnswer(...asked: Parameters<typeof fetchWhole>) {
  const { response, parts } = await fetchWhole(...asked);
  const isSentElsewhere = response.type === "opaqueredirect";
  if (response.ok && !isSentElsewhere) return { response, parts };
  const error = parse(await new Blob(parts).text())?.error;
  // A 403 that isn't from our own server says nothing about the login.
  const wasOurs = response.status === 403 && error;
  if (isSentElsewhere || response.status === 401 || wasOurs) {
    // Only opening a page brings up the login.
    window.dispatchEvent(new Event(LOGGED_OUT));
    throw new ApiError(LOGIN_RAN_OUT);
  }
  throw new ApiError(error ?? NOT_PROPER, response.status);
}

function parse(text: string) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export const listDives = (signal?: AbortSignal) =>
  send<StoredDive[]>("GET", "/dives", undefined, signal);

/** The diver's own names for places. They are saved together. */
export interface Places {
  version: number;
  groups: PlaceGroup[];
}

export const fetchPlaces = (signal?: AbortSignal) =>
  send<Places>("GET", "/places", undefined, signal);

/**
 * Saves a list that has one version. If an earlier try did arrive and only its answer was lost, trying again finds it as
 * it should be.
 */
async function saveList<T extends { version: number }>(path: string, list: T): Promise<T> {
  try {
    const { version } = await send<{ version: number }>("PUT", path, list);
    return { ...list, version };
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) throw error;
    const now = await send<T>("GET", path);
    const wanted = JSON.parse(JSON.stringify({ ...list, version: now.version }));
    if (same(now, wanted)) return now;
    throw error;
  }
}

export const savePlaces = ({ version }: Places, groups: PlaceGroup[]): Promise<Places> =>
  saveList("/places", { version, groups });

/** Certifications, plans and goals. They are saved together. */
export interface Training {
  version: number;
  entries: TrainingEntry[];
}

export const fetchTraining = (signal?: AbortSignal) =>
  send<Training>("GET", "/training", undefined, signal);

export const saveTraining = ({ version }: Training, entries: TrainingEntry[]): Promise<Training> =>
  saveList("/training", { version, entries });

/**
 * Saves a new dive. After a lost answer it may be there already, so trying again with the same id saves what was
 * changed since instead of adding another. `sent` is what was tried before.
 */
export async function createDive(
  id: string,
  fields: DiveFields,
  sent: DiveFields[],
): Promise<StoredDive> {
  const dive = { id, version: 1, fields, sources: [] };
  const { added } = await send<{ added: string[] }>("POST", "/dives/add", { dives: [dive] });
  if (added.includes(id)) return dive;
  const stored = (await listDives()).find((other) => other.id === id);
  // Not what this form sent, so it was changed elsewhere since.
  if (!stored || ![...sent, fields].some((one) => same(one, stored.fields))) {
    throw new ApiError(
      "An earlier try did arrive, and that dive was changed somewhere else since. What you see here isn't in your log.",
      409,
    );
  }
  return same(stored.fields, fields) ? stored : updateDive(toDive(stored), fields);
}

/**
 * Sends only what differs from the dive's imports, which an edit never changes. If an earlier try did arrive and only
 * its answer was lost, trying again finds the dive as it should be.
 */
export async function updateDive({ stored }: Dive, fields: DiveFields): Promise<StoredDive> {
  const { id, version } = stored;
  const typed = typedFrom(fields, stored);
  try {
    const saved = await send<{ version: number }>("PUT", `/dives/${id}`, {
      version,
      fields: typed,
    });
    return { ...stored, version: saved.version, fields: typed };
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 409) throw error;
    const now = (await listDives()).find((other) => other.id === id);
    if (now && same(now.fields, typed)) return now;
    throw error;
  }
}

/** Remembers that two dives that look alike are not the same. */
export async function markDifferent(dive: StoredDive, other: StoredDive): Promise<StoredDive> {
  const { id, version, fields } = dive;
  const typed = {
    ...fields,
    differentFrom: alsoDifferent(fields.differentFrom, other.id),
  };
  const saved = await send<{ version: number }>("PUT", `/dives/${id}`, { version, fields: typed });
  return { ...dive, version: saved.version, fields: typed };
}

export const regroupDives = (change: Regroup) =>
  send<{ version: number }>("POST", "/dives/regroup", change);
export const deleteDive = ({ id, version }: Dive) =>
  send<void>("DELETE", `/dives/${id}`, { version });

export interface Photos {
  /** Whether there is storage for them. */
  isOn: boolean;
  /** How Google knows this deployment, if it was set up to choose from Google Photos. */
  google?: string;
  photos: Photo[];
}

export const fetchPhotos = (signal?: AbortSignal) =>
  send<Photos>("GET", "/photos", undefined, signal);

/** Saves a photo with both its pictures. Can be tried again. */
export const savePhoto = (photo: Photo, small: Blob, large: Blob) =>
  send<void>("PUT", `/photos/${photo.id}`, new Blob([photoHead(photo, small.size), small, large]));

/** Says which animals are in a photo. Can be tried again. */
export const saveAnimals = ({ id }: Photo, animals: string[]) =>
  send<void>("PUT", `/photos/${id}/animals`, { animals });

/** Makes a photo the favourite of an animal, or leaves the animal without one. Can be tried again. */
export const saveFavourite = ({ id }: Photo, animal: string, isFavourite: boolean) =>
  send<void>("PUT", `/photos/${id}/favourite`, { animal, isFavourite });

export const deletePhoto = ({ id }: Photo) => send<void>("DELETE", `/photos/${id}`, {});

/** Where a picture is, to be shown. */
export const pictureAt = (id: string, size: PhotoSize) => `/api/photos/${id}/${size}`;

/** The large picture itself. */
export async function fetchPicture(id: string): Promise<Blob> {
  const { parts } = await fetchAnswer(pictureAt(id, "large"), { redirect: "manual" });
  return new Blob(parts, { type: "image/jpeg" });
}

/** Turns Google's answer into a key to what is picked there. */
export const fetchKey = (answer: Answer) => send<Key>("POST", "/google-photos/key", answer);

/** A photo that was picked in Google Photos, by way of our server. */
export async function fetchPicked(url: string, token: string): Promise<Blob> {
  const { parts } = await fetchAnswer("/api/google-photos", {
    method: "POST",
    redirect: "manual",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, token }),
  }).catch((error) => {
    throw error instanceof ApiError && error.status === 502
      ? new NotGiven(error.message, error.status)
      : error;
  });
  return new Blob(parts);
}

/** Every dive with everything recorded about it, for a backup. */
export async function fetchEverything(): Promise<SavedDive[]> {
  const result: SavedDive[] = [];
  for (const dive of await listDives()) {
    const sources = await Promise.all(
      dive.sources.map(async (source) => ({
        ...source,
        files: await send<SourceFiles>("GET", `/sources/${source.id}`),
      })),
    );
    result.push({ ...dive, sources });
  }
  return result;
}

/** Nothing is read from SSI's series yet. */
export const hasReadings = ({ kind }: Pick<Source, "kind">) => kind !== "ssi";

export const withReadings = ({ sources }: StoredDive) => sources.filter(hasReadings);

export const mayHaveSeries = (dive: StoredDive) => withReadings(dive).length > 0;

/** Unpacked. Far more than a dive has: this is a stop for files made to fill the memory. */
const MOST_CHARACTERS = 20_000_000;

/** From the copy on this device if it has one, since they never change. */
async function packedSeries(id: string): Promise<string | undefined> {
  const kept = await readReadings(id);
  if (kept) return kept.series;
  const { series } = await send<SourceFiles>("GET", `/sources/${id}`);
  await keepReadings(id, series);
  return series;
}

/** Copies the readings of a dive to this device. */
export async function keepOffline(dive: StoredDive): Promise<void> {
  for (const { id } of withReadings(dive)) await packedSeries(id);
}

/** What a page that is about to open will ask for. */
let expected: { id: string; series: Promise<Series | undefined> } | undefined;

/**
 * Starts to load the readings of a dive, so that the page that shows them needn't wait as long. Without a dive, it
 * forgets the last one, whose page isn't going to open.
 */
export function expectSeries(dive?: StoredDive) {
  expected = undefined;
  if (!dive) return;
  const early = { id: dive.id, series: loadSeries(dive) };
  expected = early;
  // The page tries again by itself, and says what went wrong.
  early.series.catch(() => {
    if (expected === early) expected = undefined;
  });
}

/** The readings of the first import that has a profile. */
export function fetchSeries(dive: StoredDive): Promise<Series | undefined> {
  const early = expected?.id === dive.id ? expected.series : undefined;
  // Only once, because they can have changed by the next time.
  expected = undefined;
  return early ?? loadSeries(dive);
}

async function loadSeries(dive: StoredDive): Promise<Series | undefined> {
  let damaged = false;
  for (const { id } of withReadings(dive)) {
    const series = await packedSeries(id);
    if (!series) continue;
    const data = await unpack(series, MOST_CHARACTERS)
      .then((text) => seriesSchema.parse(JSON.parse(text)))
      .catch(() => undefined);
    if (hasLine(data?.depthMeters)) return data;
    if (!data) damaged = true;
  }
  if (damaged) throw new DamagedReadings("The readings are damaged, or there are too many.");
  return undefined;
}

/** SSI's number for the dive site of an import from SSI. */
export async function fetchSsiSite(id: string, signal: AbortSignal): Promise<string | undefined> {
  const { original } = await send<SourceFiles>("GET", `/sources/${id}`, undefined, signal);
  return ssiSiteOf(await unpack(original, MOST_CHARACTERS));
}

/** Puts what a file says now in place of what an import of it said before. */
export async function replaceImport(
  id: string,
  { kind: _, ...now }: SavedDive["sources"][number],
): Promise<void> {
  await send<void>("PUT", `/sources/${id}`, now);
}

/** How the readings of an import in the log compare with these. */
export async function compareReadings(
  id: string,
  series: Series,
): Promise<"same" | "other" | "lacking"> {
  const packed = await packedSeries(id);
  const stored = packed ? JSON.parse(await unpack(packed, MOST_CHARACTERS)) : {};
  const given = JSON.parse(JSON.stringify(series));
  if (same(stored, given)) return "same";
  return lacks(stored, given) ? "lacking" : "other";
}

/**
 * Adds dives with their imports, from a file or a backup. What is already in the log is left alone, so
 * this can be repeated. `onSent` hears after each request what was sent and which of it was added.
 */
export async function addDives(
  dives: SavedDive[],
  onSent: (sent: string[], added: string[]) => void,
): Promise<void> {
  for (const piece of inPieces(dives)) {
    const { added } = await send<{ added: string[] }>("POST", "/dives/add", { dives: piece });
    onSent(
      piece.map(({ id }) => id),
      added,
    );
  }
}
