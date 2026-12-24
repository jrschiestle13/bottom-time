import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createDive, listDives, Unreachable } from "./api";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const serve = (answer: (signal: AbortSignal) => Promise<Response>) =>
  vi.stubGlobal("fetch", (_: string, { signal }: { signal: AbortSignal }) => answer(signal));
const never = (signal: AbortSignal) =>
  new Promise<never>((_, refuse) => signal.addEventListener("abort", () => refuse(signal.reason)));

it("gives up on saving when no answer comes", async () => {
  serve(never);
  const saved = createDive("new", {}, []).catch((error) => error);
  await vi.advanceTimersByTimeAsync(19_000);
  expect(await Promise.race([saved, "waiting"])).toBe("waiting");
  await vi.advanceTimersByTimeAsync(2000);
  expect(await saved).toBeInstanceOf(Unreachable);
});

it("waits for what comes slowly, but not for what has stopped", async () => {
  const trickle = (parts: string[]) => async (signal: AbortSignal) =>
    new Response(
      new ReadableStream({
        async pull(controller) {
          const part = parts.shift();
          if (part === undefined) return never(signal);
          await new Promise((done) => setTimeout(done, 25_000));
          controller.enqueue(new TextEncoder().encode(part));
          if (part.endsWith("]")) controller.close();
        },
      }),
    );
  serve(trickle(["[", " ", " ", "]"]));
  const slow = listDives();
  await vi.advanceTimersByTimeAsync(110_000);
  expect(await slow).toEqual([]);

  serve(trickle(["[", " "]));
  const stopped = listDives().catch((error) => error);
  await vi.advanceTimersByTimeAsync(85_000);
  expect(await stopped).toBeInstanceOf(Unreachable);
});

it("stops when told to", async () => {
  serve(never);
  const stop = new AbortController();
  const list = listDives(stop.signal).catch((error) => error);
  stop.abort();
  expect(await list).toBeInstanceOf(Unreachable);
});
