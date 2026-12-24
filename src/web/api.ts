import { inPieces, type SavedDive } from "../core/backup";
import type { Dive, DiveFields } from "../core/dive";
import type { Regroup } from "../core/match";
import { hasLine } from "../core/profile";
import {
  alsoDifferent,
  type Series,
  type SourceFiles,
  type StoredDive,
  seriesSchema,
  typedFrom,
} from "../core/source";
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

/** The log is there, but wants to know again who is asking. Only opening the page anew brings up the login. */
export class LoggedOut extends ApiError {}

/** Nobody answered. */
export class Unreachable extends ApiError {}

/** Trying again doesn't help. */
export class DamagedReadings extends ApiError {}

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      // Our own server never sends anyone elsewhere. The login in front does.
      redirect: "manual",
      ...(body !== undefined && {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
      }),
    });
  } catch {
    throw new Unreachable("Can't reach the log. Check your connection.");
  }
  if (response.type === "opaqueredirect" || response.status === 401) {
    throw new LoggedOut(
      "Your login has run out. Log in again, in another tab if something here isn't saved yet.",
    );
  }
  if (response.status === 204) return undefined as T;
  const answer = await response.json().catch(() => undefined);
  if (!response.ok || answer === undefined) {
    const message = answer?.error ?? "The log didn't answer properly. Try again in a moment.";
    throw response.status === 403
      ? new LoggedOut(message, 403)
      : new ApiError(message, response.status);
  }
  return answer as T;
}

export const listDives = () => send<StoredDive[]>("GET", "/dives");
export const createDive = (fields: DiveFields) => send<StoredDive>("POST", "/dives", fields);
/** Sends only what differs from the dive's imports, which an edit never changes. */
export async function updateDive({ stored }: Dive, fields: DiveFields): Promise<StoredDive> {
  const { id, version } = stored;
  const typed = typedFrom(fields, stored);
  const saved = await send<{ version: number }>("PUT", `/dives/${id}`, { version, fields: typed });
  return { ...stored, version: saved.version, fields: typed };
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
export const withReadings = ({ sources }: StoredDive) =>
  sources.filter(({ kind }) => kind !== "ssi");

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

/** The readings of the first import that has a profile. */
export async function fetchSeries(dive: StoredDive): Promise<Series | undefined> {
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
