import { beforeEach, describe, expect, it, vi } from "vitest";
import { workerScript } from "../../tools/service-worker";
import { fakeCaches } from "./fake-caches";

const SITE = "https://log.example";

/** Runs the real script with stand-ins for what a browser gives it. */
async function start(files: string[], version: string, network: typeof fetch, caches: unknown) {
  const heard: Record<string, (event: unknown) => void> = {};
  const listen = (name: string, listener: (event: unknown) => void) => {
    heard[name] = listener;
  };
  const script = await workerScript(files, version);
  new Function("addEventListener", "fetch", "caches", "location", script)(
    listen,
    network,
    caches,
    new URL(SITE),
  );
  const wait = async (name: string) => {
    let work: Promise<unknown> = Promise.resolve();
    heard[name]?.({ waitUntil: (given: Promise<unknown>) => (work = given) });
    await work;
  };
  return {
    install: () => wait("install"),
    activate: () => wait("activate"),
    /** Undefined if it leaves the request to the browser. */
    ask: (path: string, options: { method?: string; mode?: string; body?: FormData } = {}) => {
      const { mode = "navigate", ...init } = options;
      const request = new Request(new URL(path, SITE), init);
      Object.defineProperty(request, "mode", { value: mode });
      let answer: Promise<Response> | undefined;
      heard.fetch?.({
        request,
        waitUntil: () => {},
        respondWith: (given: Promise<Response>) => {
          answer = given;
        },
      });
      return answer;
    },
  };
}

const page = (text: string) => new Response(text, { headers: { "Content-Type": "text/html" } });
const pathOf = (asked: unknown) =>
  new URL(asked instanceof Request ? asked.url : String(asked), SITE).pathname;

describe("the service worker", () => {
  let caches: ReturnType<typeof fakeCaches>;
  let isOnline: boolean;
  const network = (async (asked: unknown) => {
    if (!isOnline) throw new TypeError("offline");
    return pathOf(asked).startsWith("/assets/") ? new Response("code") : page("from the network");
  }) as typeof fetch;

  beforeEach(() => {
    caches = fakeCaches();
    isOnline = true;
  });

  it("opens any page without a connection, and with one asks the network first", async () => {
    const worker = await start(["/", "/assets/a.js"], "1", network, caches);
    await worker.install();
    const online = await worker.ask("/dives/7");
    expect(await online?.text()).toBe("from the network");
    isOnline = false;
    expect(await (await worker.ask("/dives/7"))?.text()).toBe("from the network");
    expect(await (await worker.ask("/assets/a.js", { mode: "cors" }))?.text()).toBe("code");
  });

  it("doesn't wait forever for a weak connection", async () => {
    let isStuck = false;
    const slow = ((asked: unknown) =>
      isStuck ? new Promise(() => {}) : network(asked as string)) as typeof fetch;
    const worker = await start(["/"], "1", slow, caches);
    await worker.install();
    isStuck = true;
    vi.useFakeTimers();
    const answer = worker.ask("/");
    await vi.advanceTimersByTimeAsync(6000);
    vi.useRealTimers();
    expect(await (await answer)?.text()).toBe("from the network");
  });

  it("stays out of the log and the login", async () => {
    const worker = await start(["/"], "1", network, caches);
    expect(worker.ask("/api/dives", { mode: "cors" })).toBeUndefined();
    expect(worker.ask("/cdn-cgi/access/authorized")).toBeUndefined();
    expect(worker.ask("https://elsewhere.example/")).toBeUndefined();
  });

  it("keeps no page in place of a file, such as a login", async () => {
    const worker = await start(["/", "/assets/a.js"], "1", async () => page("Log in"), caches);
    await expect(worker.install()).rejects.toThrow("Not kept: /assets/a.js");
  });

  it("drops the version before, and not the log", async () => {
    await (await caches.open("app-0")).put("/", page("old"));
    await (await caches.open("dives")).put("/kept/log", page("log"));
    const worker = await start(["/"], "1", network, caches);
    await worker.install();
    await worker.activate();
    expect(await caches.keys()).toEqual(["dives", "app-1"]);
  });

  it("holds shared files and goes to the import page", async () => {
    const worker = await start(["/"], "1", network, caches);
    const body = new FormData();
    body.append("files", new File(["{}"], "Bläuel.json"));
    body.append("title", "A dive");
    const answer = await worker.ask("/share", { method: "POST", body });
    expect([answer?.status, answer?.headers.get("Location")]).toEqual([
      303,
      `${SITE}/import?shared`,
    ]);
    expect(await (await caches.open("shared")).keys()).toHaveLength(1);
  });

  it("keeps only so many shared files, and not for long", async () => {
    const worker = await start(["/"], "1", network, caches);
    const shared = await caches.open("shared");
    const twoDaysAgo = Date.now() - 2 * 24 * 60 * 60 * 1000;
    await shared.put(`/shared/${twoDaysAgo}-3-a`, new Response("old"));
    const share = (...sizes: number[]) => {
      const body = new FormData();
      for (const size of sizes) body.append("files", new File(["x".repeat(size)], "a.json"));
      return worker.ask("/share", { method: "POST", body });
    };
    await share(1);
    expect((await shared.keys()).map(({ url }) => url.includes(String(twoDaysAgo)))).toEqual([
      false,
    ]);
    await share(...Array(60).fill(1));
    expect(await shared.keys()).toHaveLength(50);
    // Too large as a whole, so only what fits. What waited before makes room.
    await share(...Array(7).fill(4_000_000));
    const total = (await shared.keys())
      .map(({ url }) => Number(url.split("-")[1]))
      .reduce((sum, size) => sum + size, 0);
    expect([total >= 16_000_000, total <= 20_000_000]).toEqual([true, true]);
    const paths = async () => (await shared.keys()).map(({ url }) => url);
    const before = await paths();
    // Far more than any dive.
    const answer = await share(6_000_000);
    expect(answer?.headers.get("Location")).toBe(`${SITE}/import?shared&toomuch`);
    expect(await paths()).toEqual(before);
    // Nor does one that is refused keep out what came with it.
    await share(21_000_000, 1000);
    expect((await paths()).filter((path) => path.includes("-1000-"))).toHaveLength(1);
  });

  it("judges waiting files without reading them, and shortens their names", async () => {
    const worker = await start(["/"], "1", network, caches);
    const shared = await caches.open("shared");
    await shared.put("/shared/odd", new Response(""));
    const body = new FormData();
    // The cut falls in the middle of the last fish.
    body.append("files", new File(["{}"], `${"%".repeat(199)}${"🐟".repeat(1000)}`));
    await worker.ask("/share", { method: "POST", body });
    const [only, ...others] = await shared.keys();
    expect(others).toEqual([]);
    const name = only && (await shared.match(only))?.headers.get("X-Name");
    expect(decodeURIComponent(name ?? "")).toBe("%".repeat(199));
  });
});
