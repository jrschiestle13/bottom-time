// The service worker: the part of an installed app that runs without a page. It lets the app open without a
// connection, and takes files shared from other apps. It never touches the log: see `offline.ts`.
// The build makes it `/sw.js`, by itself. So it can't import anything.

/** From the build: every file of this version of the app, and a name that differs for each version. */
declare const FILES: string[];
declare const VERSION: string;

interface WorkerEvent extends Event {
  waitUntil(work: Promise<unknown>): void;
}
interface Fetching extends WorkerEvent {
  request: Request;
  respondWith(response: Promise<Response>): void;
}

const APP = "app-";
const cacheName = APP + VERSION;
/** The same as in `offline.ts`. */
const SHARED = "shared";
/** On a boat, a connection can be there and still bring nothing. */
const PATIENCE = 3000;
/** Any website can send files here, so only so much may wait, and not for long. */
const MOST_FILES = 50;
const MOST_BYTES = 50_000_000;
const LONGEST_WAIT = 24 * 60 * 60 * 1000;

/** Keeps the whole app, or nothing. */
async function keepApp() {
  const cache = await caches.open(cacheName);
  await Promise.all(
    FILES.map(async (path) => {
      const response = await fetch(path, { cache: path === "/" ? "reload" : "default" });
      const isPage = response.headers.get("Content-Type")?.startsWith("text/html") ?? false;
      // A login page, or the app's own page in place of a file that is gone, must not be kept.
      if (!response.ok || response.redirected || isPage !== (path === "/")) {
        throw new Error(`Not kept: ${path}`);
      }
      await cache.put(path, response);
    }),
  );
}

async function dropOldApps() {
  const names = await caches.keys();
  const old = names.filter((name) => name.startsWith(APP) && name !== cacheName);
  await Promise.all(old.map((name) => caches.delete(name)));
}

const kept = (path: string) => caches.match(path, { cacheName });

/** From the network, so that the login can ask first and the version is the latest. */
async function openPage(request: Request): Promise<Response> {
  const answer = fetch(request);
  const shell = await kept("/");
  if (!shell) return answer;
  const tooLate = new Promise<Response>((done) => {
    setTimeout(() => done(shell), PATIENCE);
  });
  return Promise.race([answer, tooLate]).catch(() => shell);
}

/** Drops shared files that waited too long, and the oldest ones if there are too many. */
async function tidyShared() {
  const cache = await caches.open(SHARED);
  // Their paths begin with the time.
  const newestFirst = (await cache.keys()).toSorted((a, b) => (a.url < b.url ? 1 : -1));
  const oldest = `${location.origin}/shared/${Date.now() - LONGEST_WAIT}`;
  let bytes = 0;
  for (const [index, request] of newestFirst.entries()) {
    bytes += Number((await cache.match(request))?.headers.get("X-Size"));
    if (index >= MOST_FILES || bytes > MOST_BYTES || request.url < oldest) {
      await cache.delete(request);
    }
  }
}

/** Holds shared files until they are added on the import page, which can be after logging in. */
async function takeShared(request: Request): Promise<Response> {
  try {
    const form = await request.formData();
    const cache = await caches.open(SHARED);
    let bytes = 0;
    for (const file of form.getAll("files").slice(0, MOST_FILES)) {
      if (typeof file === "string") continue;
      bytes += file.size;
      if (bytes > MOST_BYTES) break;
      const headers = { "X-Name": encodeURIComponent(file.name), "X-Size": String(file.size) };
      const path = `/shared/${Date.now()}-${crypto.randomUUID()}`;
      await cache.put(path, new Response(file, { headers }));
    }
    await tidyShared();
  } catch {
    // The page says that nothing arrived.
  }
  return Response.redirect(new URL("/import?shared", request.url).href, 303);
}

addEventListener("install", (event) => (event as WorkerEvent).waitUntil(keepApp()));
// Only once no page uses the version before, which may still need its files.
addEventListener("activate", (event) => (event as WorkerEvent).waitUntil(dropOldApps()));

addEventListener("fetch", (event) => {
  const { request, respondWith } = event as Fetching;
  const respond = respondWith.bind(event);
  const { origin, pathname } = new URL(request.url);
  // Under /cdn-cgi/ Cloudflare finishes the login.
  if (origin !== location.origin || /^\/(api|cdn-cgi)\//.test(pathname)) return;
  if (pathname === "/share" && request.method === "POST") respond(takeShared(request));
  else if (request.method !== "GET") return;
  else if (request.mode === "navigate") {
    respond(openPage(request));
    (event as Fetching).waitUntil(tidyShared().catch(() => {}));
  } else if (FILES.includes(pathname)) {
    respond(kept(pathname).then((response) => response ?? fetch(request)));
  }
});
