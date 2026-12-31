import type { StoredDive } from "../core/source";
import type { Photos, Places, Training } from "./api";

// The copy of the log on a device, for reading it without a connection. Only an app that was installed
// keeps one, so looking at the log in a browser on someone else's computer leaves no dives there.

const DIVES = "dives";
/** The same as in `worker.ts`. */
const SHARED = "shared";
const LOG = "/kept/log";
const readingsAt = (sourceId: string) => `/kept/readings/${sourceId}`;

export const isInstalled = () =>
  "caches" in globalThis && matchMedia("(display-mode: standalone)").matches;

export interface LogCopy {
  /** When it was loaded, in UTC. */
  at: string;
  dives: StoredDive[];
  /** Not in copies from before there were any. */
  places?: Places;
  /** What is known of them. The pictures aren't kept. */
  photos?: Photos;
  training?: Training;
}

/** Keeping a copy is extra: a full disk or a private window mustn't get in the way of anything else. */
async function attempt<T>(work: () => Promise<T>): Promise<T | undefined> {
  try {
    return await work();
  } catch {
    return undefined;
  }
}

const read = <T>(path: string) =>
  attempt(async (): Promise<T | undefined> => {
    if (!isInstalled()) return undefined;
    const response = await (await caches.open(DIVES)).match(path);
    return response?.json();
  });

const write = (path: string, value: unknown) =>
  attempt(async () => {
    if (isInstalled()) await (await caches.open(DIVES)).put(path, Response.json(value));
  });

export const readLog = () => read<LogCopy>(LOG);

/** One after another, so that the last one stays. */
let writing: Promise<unknown> = Promise.resolve();

/** Keeps the log as it is now, and forgets the readings of imports that are gone. */
export function keepLog(
  { dives, places, photos, training }: Omit<Required<LogCopy>, "at">,
  loadedAt: Date,
): Promise<unknown> {
  writing = writing.then(async () => {
    const at = loadedAt.toISOString();
    await write(LOG, { at, dives, places, photos, training } satisfies LogCopy);
    await attempt(async () => {
      const cache = await caches.open(DIVES);
      const wanted = new Set([
        LOG,
        ...dives.flatMap(({ sources }) => sources.map(({ id }) => readingsAt(id))),
      ]);
      for (const request of await cache.keys()) {
        if (!wanted.has(new URL(request.url).pathname)) await cache.delete(request);
      }
    });
  });
  return writing;
}

/** The packed readings of an import, which never change. */
export const readReadings = (sourceId: string) => read<{ series?: string }>(readingsAt(sourceId));
export const keepReadings = (sourceId: string, series: string | undefined) =>
  write(readingsAt(sourceId), { series });

export interface SharedFile {
  file: File;
  /** Where it waits on this device. */
  path: string;
}

/** Files shared from another app. They wait here until they are dealt with, so closing the app loses none. */
export async function readShared(): Promise<SharedFile[]> {
  const cache = await attempt(() => caches.open(SHARED));
  const found: SharedFile[] = [];
  const stuck = await attempt(async () => localStorage.getItem(READING));
  if (stuck) await forgetShared(stuck);
  await attempt(async () => localStorage.removeItem(READING));
  // The newest first, which is most likely the one just shared.
  for (const request of ((await attempt(async () => cache?.keys())) ?? []).toReversed()) {
    const path = new URL(request.url).pathname;
    // One that can't be read mustn't hide the others.
    const file = await attempt(async () => {
      const response = await cache?.match(request);
      const name = decodeURIComponent(response?.headers.get("X-Name") ?? "");
      return response && new File([await response.text()], name);
    });
    if (file) found.push({ file, path });
    else await forgetShared(path);
  }
  return found;
}

/** Which shared file is being read now. */
const READING = "reading-shared";

/**
 * Remembers which file is being read until that is done. One that crashes the page, or takes so long that someone
 * closes it, would do so every time, so it doesn't get a second chance.
 */
export async function readOnce(path: string, read: () => Promise<void>): Promise<void> {
  await attempt(async () => localStorage.setItem(READING, path));
  try {
    await read();
  } finally {
    await attempt(async () => localStorage.removeItem(READING));
  }
}

export const forgetShared = (path: string) =>
  attempt(async () => (await caches.open(SHARED)).delete(path));
