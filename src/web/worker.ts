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
const MOST_BYTES = 20_000_000;
/** Several times what a dive has. */
const LARGEST = 5_000_000;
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

/**
 * Drops shared files that waited too long, and the oldest ones if there are too many. Goes only by their paths,
 * `/shared/TIME-BYTES-ID`, since a file made to be a nuisance may be one that can't be read back.
 */
async function tidyShared() {
  const cache = await caches.open(SHARED);
  const waiting = (await cache.keys()).map((request) => {
    const [time, bytes] = (new URL(request.url).pathname.split("/").at(-1) ?? "").split("-");
    // One without these is dropped, as if it were ages old.
    return { request, time: Number(time) || 0, bytes: Number(bytes) || 0 };
  });
  let total = 0;
  for (const [index, file] of waiting.toSorted((a, b) => b.time - a.time).entries()) {
    total += file.bytes;
    const isRecent = Date.now() - file.time < LONGEST_WAIT;
    if (index < MOST_FILES && total <= MOST_BYTES && isRecent) continue;
    await cache.delete(file.request);
  }
}

/** Short enough to keep beside a file, and without half a character at the end. */
const nameOf = (file: File) =>
  encodeURIComponent(file.name.slice(0, 200).replace(/[\uD800-\uDBFF]$/, ""));

/** Holds shared files until they are added on the import page, which can be after logging in. */
async function takeShared(request: Request): Promise<Response> {
  let isTooMuch = false;
  try {
    const form = await request.formData();
    const cache = await caches.open(SHARED);
    let total = 0;
    const files = form.getAll("files").filter((file) => typeof file !== "string");
    isTooMuch = files.length > MOST_FILES;
    for (const file of files.slice(0, MOST_FILES)) {
      if (file.size > LARGEST || total + file.size > MOST_BYTES) {
        isTooMuch = true;
        continue;
      }
      total += file.size;
      const path = `/shared/${Date.now()}-${file.size}-${crypto.randomUUID()}`;
      await cache.put(
        path,
        new Response(file, {
          // A type of its own could be as long as someone likes.
          headers: { "Content-Type": "application/json", "X-Name": nameOf(file) },
        }),
      );
    }
  } catch {
    // The page says that nothing arrived.
  }
  await tidyShared().catch(() => {});
  return Response.redirect(
    new URL(`/import?shared${isTooMuch ? "&toomuch" : ""}`, request.url).href,
    303,
  );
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
