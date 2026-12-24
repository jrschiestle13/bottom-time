import { inPieces, type SavedDive } from "../core/backup";
import type { Dive, DiveFields } from "../core/dive";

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

export const listDives = () => send<Dive[]>("GET", "/dives");
export const createDive = (fields: DiveFields) => send<Dive>("POST", "/dives", fields);
export const updateDive = ({ id, version }: Dive, fields: DiveFields) =>
  send<Dive>("PUT", `/dives/${id}`, { version, fields });
export const deleteDive = ({ id, version }: Dive) =>
  send<void>("DELETE", `/dives/${id}`, { version });

/**
 * Sends a backup in pieces, and hears after each how many dives were added so far. Safe to repeat: dives
 * that are already there are left alone.
 */
export async function restoreDives(
  dives: SavedDive[],
  onProgress: (added: number) => void,
): Promise<void> {
  let added = 0;
  for (const piece of inPieces(dives)) {
    added += (await send<{ added: number }>("POST", "/restore", { dives: piece })).added;
    onProgress(added);
  }
}
