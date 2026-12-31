import {
  askAt,
  FORMS,
  PICKER_API,
  PICKING,
  type Picked,
  pickedSchema,
  type Session,
  sessionSchema,
} from "../core/google-photos";
import { ApiError, fetchKey, fetchPicked } from "./api";
import { type Choice, nameFor, prepare } from "./pictures";

// Choosing from Google Photos takes a second window, for Google's own pages. It opens at a page of ours, `PICKING`, or
// goes there after Google has asked whether we may. Google can cut the tie between the two windows on the way, so they
// talk through a channel that only pages of this app can hear.

const CHANNEL = "google-photos";

/** From that window: it is at our page, perhaps with an answer from Google. */
interface Arrived {
  state: string;
  code?: string;
}
/** To that window: where to go next, or nowhere. */
interface Next {
  to: string;
  go?: string;
}

const isGoogle = (address: string) => new URL(address).origin === "https://photos.google.com";

/** What the second window does whenever it is at our own page. */
export function answerHere(root: HTMLElement) {
  const params = new URLSearchParams(window.location.search);
  const [state, code] = [params.get("state"), params.get("code")];
  window.history.replaceState(null, "", PICKING);
  document.title = "Google Photos · Bottom Time";
  root.textContent = "One moment…";
  if (!state) {
    root.textContent = "Nothing to do here. You can close this window.";
    return;
  }
  const channel = new BroadcastChannel(CHANNEL);
  channel.onmessage = ({ data }: MessageEvent<Next>) => {
    if (data.to !== state) return;
    channel.close();
    if (data.go && isGoogle(data.go)) window.location.replace(data.go);
    else {
      root.textContent = "You can close this window.";
      window.close();
    }
  };
  channel.postMessage({ state, ...(code && { code }) } satisfies Arrived);
}

/** The key to what was picked, for as long as it works. Never stored. */
let key: { token: string; until: number } | undefined;
/** Enough to pick and fetch some photos. In milliseconds. */
const LEAST_LEFT = 20 * 60 * 1000;

const NO_ANSWER = "Google Photos didn't answer properly. Try again.";

async function ask(method: string, path: string, token: string, signal?: AbortSignal) {
  const answer = await fetch(`${PICKER_API}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    ...(method === "POST" && { body: "{}" }),
    ...(signal && { signal }),
  }).catch((error) => {
    if (signal?.aborted) throw error;
    throw new ApiError("Can't reach Google Photos. Check your connection.");
  });
  if (answer.status === 401) {
    key = undefined;
    throw new ApiError("Google's permission has run out. Try again.");
  }
  if (answer.status === 403) {
    key = undefined;
    throw new ApiError(
      "Google Photos refused. If this is the first time, its Picker API may not be switched on yet.",
    );
  }
  if (!answer.ok) throw new ApiError(NO_ANSWER);
  return answer.json().catch(() => undefined);
}

const LOOKS = "popup,width=960,height=760";

/** What goes to Google instead of the text itself, which only our server tells it later. */
async function challengeFor(verifier: string): Promise<string> {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(hash)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replaceAll("=", "");
}

/** A stop that `signal` can end early. */
const wait = (seconds: number, signal: AbortSignal) =>
  new Promise<void>((done, fail) => {
    const timer = setTimeout(done, seconds * 1000);
    signal.addEventListener("abort", () => {
      clearTimeout(timer);
      fail(signal.reason);
    });
  });

/**
 * Opens Google's window and waits until photos were picked there. Has to be called right when a button is pressed, or
 * the browser won't open one. `signal` ends the waiting, since nothing says so when that window is closed.
 * Once the photos were read, `forget` tells Google that we are done with them.
 */
export async function pick(
  client: string,
  signal: AbortSignal,
): Promise<{ photos: Choice[]; forget: () => void }> {
  const state = crypto.randomUUID();
  const usable = key && key.until - Date.now() > LEAST_LEFT ? key : undefined;
  const page = window.location.origin + PICKING;
  const channel = new BroadcastChannel(CHANNEL);
  const tell = (go?: string) =>
    channel.postMessage({ to: state, ...(go && { go }) } satisfies Next);
  try {
    const arrived = new Promise<Arrived>((done, fail) => {
      channel.onmessage = ({ data }: MessageEvent<Arrived>) => {
        if (data.state === state) done(data);
      };
      signal.addEventListener("abort", () => fail(signal.reason));
    });
    // Before anything is waited for.
    const opened = window.open(usable ? `${page}?state=${state}` : "", "_blank", LOOKS);
    if (!opened) {
      arrived.catch(() => {});
      throw new ApiError("The browser didn't open Google's window. Allow pop-ups for this page.");
    }
    const verifier = crypto.randomUUID() + crypto.randomUUID();
    if (!usable) opened.location.href = askAt(client, page, state, await challengeFor(verifier));
    const { code } = await arrived;
    if (!usable) {
      if (!code) throw new ApiError("Google Photos wasn't allowed, so nothing was chosen.");
      const { access_token, expires_in } = await fetchKey({ code, verifier });
      key = { token: access_token, until: Date.now() + expires_in * 1000 };
    }
    const token = (usable ?? key)?.token;
    if (!token) throw new ApiError(NO_ANSWER);

    const session = sessionSchema.safeParse(await ask("POST", "/sessions", token, signal)).data;
    if (!session?.pickerUri) throw new ApiError(NO_ANSWER);
    // With this at the end, the window closes by itself afterwards.
    tell(`${session.pickerUri}/autoclose`);
    await untilPicked(session, token, signal);
    const picked = await listPicked(session.id, token, signal);
    return {
      photos: picked.map((one) => toChoice(one, token)),
      // It does so by itself after a while too.
      forget: () => {
        ask("DELETE", `/sessions/${encodeURIComponent(session.id)}`, token).catch(() => {});
      },
    };
  } catch (error) {
    // If it is still at our page, it can go.
    tell();
    throw error;
  } finally {
    channel.close();
  }
}

/** In seconds, for when Google doesn't say. */
const PAUSE = 5;
const LONGEST = 30 * 60;

async function untilPicked(session: Session, token: string, signal: AbortSignal) {
  const start = Date.now();
  let now: Session | undefined = session;
  while (!now.mediaItemsSet) {
    const { pollInterval = PAUSE, timeoutIn = LONGEST }: NonNullable<Session["pollingConfig"]> =
      now.pollingConfig ?? {};
    if (timeoutIn === 0 || Date.now() - start > LONGEST * 1000) {
      throw new ApiError("Nothing was chosen in Google Photos for a long time. Try again.");
    }
    await wait(Math.max(pollInterval, 1), signal);
    const path = `/sessions/${encodeURIComponent(session.id)}`;
    now = sessionSchema.safeParse(await ask("GET", path, token, signal)).data;
    if (!now) throw new ApiError(NO_ANSWER);
  }
}

async function listPicked(session: string, token: string, signal: AbortSignal): Promise<Picked[]> {
  const all: Picked[] = [];
  let next: string | undefined;
  do {
    const params = new URLSearchParams({ sessionId: session, pageSize: "100" });
    if (next) params.set("pageToken", next);
    const page = pickedSchema.safeParse(await ask("GET", `/mediaItems?${params}`, token, signal));
    if (!page.success) throw new ApiError(NO_ANSWER);
    all.push(...page.data.mediaItems);
    next = page.data.nextPageToken;
  } while (next);
  return Promise.all(all.map(async (one) => ({ ...one, id: await idFor(one.id) })));
}

/** Google's own id is too long for one of ours. The same photo always gets the same one. */
const idFor = (id: string) => nameFor(new TextEncoder().encode(`google-photos ${id}`));

function toChoice({ id, type, mediaFile }: Picked, token: string): Choice {
  const get = (form: keyof typeof FORMS) => fetchPicked(mediaFile.baseUrl + FORMS[form], token);
  return {
    id,
    name: mediaFile.filename ?? "a photo without a name",
    open: async () =>
      type === "VIDEO"
        ? undefined
        : prepare(await get("original"), { name: id, other: () => get("jpeg") }),
  };
}
