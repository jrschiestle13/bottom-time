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

  it("removes the password and token if SSI repeats them, also inside a link", async () => {
    const link = new URLSearchParams({ token: TOKEN, p: PASSWORD });
    const { content, removed } = await exportLogbook(
      EMAIL,
      PASSWORD,
      ssi({
        ...good,
        get_divelog: {
          logbook_details: [{ notes: "A turtle" }],
          token: TOKEN,
          [TOKEN]: 1,
          next: [
            `x?token=${TOKEN}&p=${PASSWORD}`,
            `x?${link}`,
            `x?p=${encodeURIComponent(PASSWORD).toLowerCase()}`,
          ],
        },
      }),
    );
    expect(removed).toBe(7);
    expect(content).toContain("A turtle");
    expect(content).toContain("x?token=[removed]&p=[removed]");
    expect(content).toContain("x?p=[removed]");
    for (const secret of [TOKEN, PASSWORD]) {
      expect(content).not.toContain(secret);
      expect(decodeURIComponent(content.replaceAll("+", " "))).not.toContain(secret);
    }
  });

  it.each([
    ["Reef*42", "Reef%2A42"],
    ["Reef! 42", "Reef%21%2042"],
    ["Reef! 42", "Reef%21+42"],
    ["Réef(1)", "R%c3%A9ef%281%29"],
    ["a.b\\c|d", "a.b\\c|d"],
    ["12345678", 12345678],
    ["50%off", "50%25off"],
    ["100%", "100%25"],
  ])("removes the password %s written as %s", async (password, written) => {
    const get_divelog = { logbook_details: [{ a: written, b: "aXb Reef" }] };
    const { content, removed } = await exportLogbook(
      EMAIL,
      password,
      ssi({ ...good, get_divelog }),
    );
    expect(removed).toBe(1);
    expect(JSON.parse(content).responses.get_divelog.logbook_details).toEqual([
      { a: "[removed]", b: "aXb Reef" },
    ]);
  });

  it("keeps the names of the answers, whatever the password is", async () => {
    const { content } = await exportLogbook(EMAIL, "get_divelog", ssi(good));
    expect(JSON.parse(content).responses.get_divelog).toEqual(good.get_divelog);
  });

  it("stops when the password is part of a field's name", async () => {
    const get_divelog = { logbook_details: [{ odin_user_log_date: "2020-01-02" }] };
    await expect(exportLogbook(EMAIL, "user", ssi({ ...good, get_divelog }))).rejects.toThrow(
      "Change your password at SSI",
    );
  });

  it("still saves the dives when the wildlife names don't come", async () => {
    const answers = { ...good, get_wildlife_vars: new Response("", { status: 500 }) };
    const { content, wildlife } = await exportLogbook(EMAIL, PASSWORD, ssi(answers));
    expect(wildlife).toBe(false);
    expect(JSON.parse(content).responses).toMatchObject({
      get_divelog: good.get_divelog,
      get_wildlife_vars: null,
    });
  });

  it.each([
    ["the wrong password", { ...good, authenticate: { authenticated: false } }, "didn't accept"],
    ["no token", { ...good, authenticate: {} }, "didn't accept"],
    ["being signed out", { ...good, get_divelog: { status: 401 } }, "signed us out"],
    ["a server error", { ...good, authenticate: new Response("", { status: 503 }) }, "503"],
    ["a web page", { ...good, get_divelog: new Response("<html>") }, "expected form"],
    ["no logbook", { ...good, get_divelog: {} }, "no logbook"],
  ])("explains %s", async (_, answers, message) => {
    const problem = await failure(ssi(answers));
    expect(problem.message).toContain(message);
    expect(problem.message).not.toContain("ss word");
    expect(problem.message).not.toContain("api.divessi.com");
  });

  it("never lets a network error show the address", async () => {
    const error = await failure(async (address) => {
      throw new TypeError(`fetch failed: ${address}`);
    });
    expect(error.message).toBe("Couldn't reach SSI. Check your connection and try again.");
    expect(error.cause).toBeUndefined();
  });
});
