import { inPieces, type SavedDive } from "../core/backup";
import type { Dive, DiveFields } from "../core/dive";
import { type SourceFiles, type StoredDive, typedFrom } from "../core/source";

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

async function send<T>(method: string, path: string, body?: unknown): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method,
      ...(body !== undefined && {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
      }),
    });
  } catch {
    throw new ApiError("Can't reach the log. Check your connection and try again.");
  }
  if (response.status === 204) return undefined as T;
  const answer = await response.json().catch(() => undefined);
  if (!response.ok || answer === undefined) {
    const message = answer?.error ?? "The log didn't answer properly. Try again in a moment.";
    throw new ApiError(message, response.status);
  }
  return answer as T;
}

export const listDives = () => send<StoredDive[]>("GET", "/dives");
export const createDive = (fields: DiveFields) => send<StoredDive>("POST", "/dives", fields);
/** Sends only what differs from the dive's imports, which an edit never changes. */
export async function updateDive(
  { id, version, sources }: Dive,
  fields: DiveFields,
): Promise<StoredDive> {
  const typed = typedFrom(fields, sources);
  const saved = await send<{ version: number }>("PUT", `/dives/${id}`, { version, fields: typed });
  return { id, version: saved.version, fields: typed, sources };
}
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
