import {
  askAt,
  FORMS,
  PICKER_API,
  type Picked,
  pickedSchema,
  readAnswer,
  type Session,
  sessionSchema,
} from "../core/google-photos";
import { ApiError, fetchPicked } from "./api";
import { type Choice, nameFor, prepare } from "./pictures";

// Choosing from Google Photos takes a second window, for Google's own pages. It opens at a page of ours, `PICKING`, or
// goes there after Google has asked whether we may. Google can cut the tie between the two windows on the way, so they
// talk through a channel that only pages of this app can hear.

/** The page that Google sends the window back to. It has to be known there: see docs/deploying.md. */
export const PICKING = "/google-photos";
const CHANNEL = "google-photos";

/** From that window: it is at our page, perhaps with an answer from Google. */
interface Arrived {
  state: string;
  token?: string | undefined;
  seconds?: number;
}
/** To that window: where to go next, or nowhere. */
interface Next {
  to: string;
  go?: string;
}

const isGoogle = (address: string) => new URL(address).origin === "https://photos.google.com";

/** What the second window does whenever it is at our own page. */
export function answerHere(root: HTMLElement) {
  const { hash } = window.location;
  // The key to the photos shouldn't stay in the address.
  window.history.replaceState(null, "", PICKING);
  document.title = "Google Photos · Bottom Time";
  root.textContent = "One moment…";
  const { state, token, seconds } = readAnswer(hash);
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
  channel.postMessage({ state, token, seconds } satisfies Arrived);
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
  if (answer.status === 401 || answer.status === 403) {
    key = undefined;
    throw new ApiError(
      "Google Photos didn't allow it. Try again, and tick the box if Google asks.",
    );
  }
  if (!answer.ok) throw new ApiError(NO_ANSWER);
  return answer.json();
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
 */
export async function pick(client: string, signal: AbortSignal): Promise<Choice[]> {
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
    const address = usable ? `${page}#state=${state}` : askAt(client, page, state);
    if (!window.open(address, "_blank", "popup,width=960,height=760")) {
      arrived.catch(() => {});
      throw new ApiError("The browser didn't open Google's window. Allow pop-ups for this page.");
    }
    const { token = usable?.token, seconds = 0 } = await arrived;
    if (!token) throw new ApiError("Google Photos wasn't allowed, so nothing was chosen.");
    if (!usable) key = { token, until: Date.now() + seconds * 1000 };

    const session = sessionSchema.safeParse(await ask("POST", "/sessions", token, signal)).data;
    if (!session?.pickerUri) throw new ApiError(NO_ANSWER);
    // With this at the end, the window closes by itself afterwards.
    tell(`${session.pickerUri}/autoclose`);
    await untilPicked(session, token, signal);
    return (await listPicked(session.id, token, signal)).map((one) => toChoice(one, token));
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
