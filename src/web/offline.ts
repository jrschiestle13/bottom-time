import type { StoredDive } from "../core/source";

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
}

/** Keeping a copy is extra: a full disk or a private window mustn't get in the way of anything else. */
const attempt = <T>(work: () => Promise<T>): Promise<T | undefined> =>
  work().catch(() => undefined);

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
export function keepLog(dives: StoredDive[], now: Date): Promise<unknown> {
  writing = writing.then(async () => {
    await write(LOG, { at: now.toISOString(), dives } satisfies LogCopy);
    await attempt(async () => {
      if (!isInstalled()) return;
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

/** Files shared from another app, which are then gone from here. */
export async function takeShared(): Promise<File[]> {
  const files = await attempt(async () => {
    if (!("caches" in globalThis)) return [];
    const cache = await caches.open(SHARED);
    return Promise.all(
      (await cache.keys()).map(async (request) => {
        const response = await cache.match(request);
        const content = await response?.blob();
        await cache.delete(request);
        const name = decodeURIComponent(response?.headers.get("X-Name") ?? "");
        return new File(content ? [content] : [], name);
      }),
    );
  });
  return files ?? [];
}
