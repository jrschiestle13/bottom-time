import { describe, expect, it, vi } from "vitest";
import { exportLogbook } from "./ssi-export";

const EMAIL = "diver@example.com";
const PASSWORD = "p&ss word+1";
const TOKEN = "tok/en+1";

const good: Record<string, unknown> = {
  authenticate: { authenticated: true, token: TOKEN },
  get_divelog: {
    logbook_sites: [],
    logbook_details: [{ odin_user_log_nr: 1, odin_user_log_something_new: "kept" }],
  },
  get_wildlife_vars: { wildlife: { animal: [{ id: "1", title_key: "eagle_ray" }] } },
};

/** A stand-in for SSI. Nothing here goes near the network. */
const ssi = (answers: Record<string, unknown>) =>
  vi.fn<typeof fetch>(async (address) => {
    const answer = answers[new URL(String(address)).searchParams.get("what") ?? ""];
    return answer instanceof Response ? answer : Response.json(answer);
  });

const failure = async (request: typeof fetch) => {
  try {
    await exportLogbook(EMAIL, PASSWORD, request);
  } catch (error) {
    return error as Error;
  }
  throw new Error("It should have failed.");
};

describe("SSI export", () => {
  it("saves SSI's answers as they came, including fields it doesn't know", async () => {
    const { dives, content } = await exportLogbook(EMAIL, PASSWORD, ssi(good));
    expect(dives).toBe(1);
    expect(JSON.parse(content)).toEqual({
      format: "bottom-time-ssi-export",
      version: 1,
      exportedAt: expect.any(String),
      responses: {
        get_divelog: good.get_divelog,
        get_wildlife_vars: good.get_wildlife_vars,
      },
    });
  });

  it("sends the password once, only to SSI, and only makes read requests", async () => {
    const request = ssi(good);
    await exportLogbook(EMAIL, PASSWORD, request);
    const urls = request.mock.calls.map(([address]) => new URL(String(address)));
    expect(urls.map((url) => url.searchParams.get("what"))).toEqual([
      "authenticate",
      "get_divelog",
      "get_wildlife_vars",
    ]);
    expect(urls.map((url) => url.searchParams.get("p"))).toEqual([PASSWORD, null, null]);
    expect(urls[1]?.searchParams.get("token")).toBe(TOKEN);
    for (const [index, url] of urls.entries()) {
      expect(url.origin).toBe("https://api.divessi.com");
      const options = request.mock.calls[index]?.[1];
      expect(options).toMatchObject({ redirect: "error" });
      expect(options?.method).toBeUndefined();
    }
  });

  it("removes the password and token if SSI repeats them", async () => {
    const { content } = await exportLogbook(
      EMAIL,
      PASSWORD,
      ssi({
        ...good,
        get_divelog: {
          logbook_details: [],
          token: TOKEN,
          next: [`x?token=${TOKEN}&p=${PASSWORD}`],
        },
      }),
    );
    expect(content).not.toContain(TOKEN);
    expect(content).not.toContain(PASSWORD);
  });

  it.each([
    ["the wrong password", { ...good, authenticate: { authenticated: false } }, "didn't accept"],
    ["no token", { ...good, authenticate: {} }, "didn't accept"],
    ["being signed out", { ...good, get_divelog: { status: 401 } }, "signed us out"],
    ["a server error", { ...good, authenticate: new Response("", { status: 503 }) }, "503"],
    ["a web page", { ...good, get_divelog: new Response("<html>") }, "expected form"],
    ["no logbook", { ...good, get_divelog: {} }, "no logbook"],
  ])("explains %s", async (_, answers, message) => {
    expect((await failure(ssi(answers))).message).toContain(message);
  });

  it("never lets a network error show the address", async () => {
    const error = await failure(async (address) => {
      throw new TypeError(`fetch failed: ${address}`);
    });
    expect(error.message).toBe("Couldn't reach SSI. Check your connection and try again.");
    expect(error.cause).toBeUndefined();
  });
});
