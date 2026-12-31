// @vitest-environment jsdom
import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type * as Google from "./google";

const CLIENT = "1-a.apps.googleusercontent.com";
const PICKER = "https://photospicker.googleapis.com/v1/";

let google: typeof Google;
let channel: BroadcastChannel;
let opened: string[];
let calls: string[];
let sentKey: { code: string; verifier: string } | undefined;
/** What Google answers when asked whether the picking is done, one after the other. */
let polls: Response[];
/** While photos are still being picked. */
const UNPICKED = { id: "one", pollingConfig: { pollInterval: "1s", timeoutIn: "900s" } };

const opening = (address: string) => {
  opened.push(address);
  const url = new URL(address);
  const isAsking = url.origin === "https://accounts.google.com";
  channel.postMessage({
    state: url.searchParams.get("state"),
    ...(isAsking && { code: "a-code" }),
  });
};

beforeEach(async () => {
  // The key is kept between tries, so each test starts afresh.
  vi.resetModules();
  google = await import("./google");
  channel = new BroadcastChannel("google-photos");
  opened = [];
  calls = [];
  sentKey = undefined;
  polls = [];
  vi.spyOn(window, "open").mockImplementation((address) => {
    if (address) opening(String(address));
    return {
      location: {
        set href(to: string) {
          opening(to);
        },
      },
    } as unknown as Window;
  });
  vi.stubGlobal("fetch", async (address: string, init: RequestInit = {}) => {
    if (address === "/api/google-photos/key") {
      sentKey = JSON.parse(String(init.body));
      return Response.json({ access_token: "the-key", expires_in: 3599 });
    }
    if (address === "/api/google-photos") {
      calls.push(JSON.parse(String(init.body)).url);
      return new Response("a photo");
    }
    calls.push(`${init.method} ${address.replace(PICKER, "").split("?")[0]}`);
    if (init.method === "DELETE") return Response.json({});
    if (address.includes("mediaItems")) {
      const mediaFile = { baseUrl: "https://lh3.googleusercontent.com/a", filename: "a.heic" };
      return Response.json({ mediaItems: [{ id: "a", type: "PHOTO", mediaFile }] });
    }
    if (init.method === "GET") {
      return polls.shift() ?? Response.json({ id: "one", mediaItemsSet: true });
    }
    return Response.json({
      ...UNPICKED,
      pickerUri: "https://photos.google.com/picker/one",
    });
  });
});
afterEach(() => {
  channel.close();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const pick = (signal = new AbortController().signal) => google.pick(CLIENT, signal);

describe("picking in Google Photos", () => {
  it("asks once, with a challenge that only our server can answer, and uses the key again", async () => {
    await pick();
    const [asked] = opened.map((address) => new URL(address));
    const verifier = sentKey?.verifier ?? "";
    expect(sentKey?.code).toBe("a-code");
    expect(asked?.searchParams.get("code_challenge")).toBe(
      createHash("sha256").update(verifier).digest("base64url"),
    );
    sentKey = undefined;
    await pick();
    expect(opened[1]).toMatch(/\/google-photos\?state=/);
    expect(sentKey).toBeUndefined();
  });

  it("goes on waiting after a failed try, since photos are still being picked", async () => {
    polls = [new Response(null, { status: 503 }), Response.json(UNPICKED)];
    const { photos, forget } = await pick();
    expect(photos.map(({ name }) => name)).toEqual(["a.heic"]);
    expect(calls).not.toContain("DELETE sessions/one");
    forget();
    expect(calls.at(-1)).toBe("DELETE sessions/one");
  });

  it("stops at once if Google refuses, or if told to, and cleans up", async () => {
    polls = [new Response(null, { status: 403 })];
    await expect(pick()).rejects.toThrow("Google Photos refused.");
    expect(calls.at(-1)).toBe("DELETE sessions/one");
    calls = [];
    const stop = new AbortController();
    const stopped = pick(stop.signal);
    await vi.waitFor(() => expect(calls).toContain("POST sessions"));
    stop.abort();
    await expect(stopped).rejects.toThrow();
    expect(calls).toEqual(["POST sessions", "DELETE sessions/one"]);
  });

  it("asks Google for a JPEG of what the browser can't open", async () => {
    vi.stubGlobal("createImageBitmap", async () => {
      throw new Error("Not one of ours");
    });
    const { photos } = await pick();
    calls = [];
    expect(await photos[0]?.open()).toBeUndefined();
    expect(calls).toEqual([
      "https://lh3.googleusercontent.com/a=d",
      "https://lh3.googleusercontent.com/a=w2048-h2048",
    ]);
  });
});

describe("the window that comes back from Google", () => {
  const comeBack = (search: string) => {
    window.history.replaceState(null, "", `/google-photos${search}`);
    const root = document.createElement("div");
    google.answerHere(root);
    return root;
  };

  it("passes on the answer and takes it out of the address", async () => {
    const heard = new Promise((done) => {
      channel.onmessage = ({ data }) => done(data);
    });
    comeBack("?state=me&code=a-code");
    expect(await heard).toEqual({ state: "me", code: "a-code" });
    expect(window.location.search).toBe("");
  });

  it("goes nowhere but to Google Photos", async () => {
    const close = vi.spyOn(window, "close").mockImplementation(() => {});
    const root = comeBack("?state=you");
    channel.postMessage({ to: "someone else" });
    channel.postMessage({ to: "you", go: "https://example.com/" });
    await vi.waitFor(() => expect(close).toHaveBeenCalledTimes(1));
    expect(root.textContent).toBe("You can close this window.");
  });

  it("says so if nobody waits for it any more", () => {
    vi.useFakeTimers();
    const root = comeBack("?state=me");
    expect(root.textContent).toBe("One moment…");
    vi.advanceTimersByTime(20_000);
    expect(root.textContent).toMatch(/isn't waiting for this any more/);
    expect(comeBack("").textContent).toMatch(/^Nothing to do here/);
  });
});
