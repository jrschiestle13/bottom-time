// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { StoredDive } from "../core/source";
import { App } from "./App";

vi.mock("./globe/Globe", () => ({ default: () => null }));

let log: StoredDive[];
let training: { version: number; entries: unknown[] };

const at = () => window.location.pathname + window.location.search;
const arriveAt = (page: string) => waitFor(() => expect(at()).toBe(page));
const back = async (page: string) => {
  window.history.back();
  await arriveAt(page);
};
const open = (path: string) => {
  // A page of its own, with nothing before it that the app knows of.
  window.history.pushState(null, "", path);
  render(<App />);
  return userEvent.setup();
};
const click = async (
  user: ReturnType<typeof userEvent.setup>,
  role: string,
  name: string | RegExp,
) => user.click((await screen.findAllByRole(role, { name }))[0] as HTMLElement);

beforeEach(async () => {
  // So that no test is a double tap after the one before.
  await new Promise((done) => setTimeout(done, 400));
  const dive = (id: string, place: string, longitude: number, siteName = id): StoredDive => ({
    id,
    version: 1,
    fields: { siteName, place, latitude: 10, longitude, wildlife: [{ name: "Seahorse" }] },
    sources: [],
  });
  log = [dive("reef", "Bonaire", 20), dive("wreck", "Curaçao", 60)];
  training = { version: 1, entries: [{ id: "first", kind: "earned", name: "First course" }] };
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  vi.stubGlobal("fetch", async (address: string, { method = "GET", body }: RequestInit = {}) => {
    const sent = body ? JSON.parse(String(body)) : undefined;
    if (address === "/api/places") return Response.json({ version: 0, groups: [] });
    if (address === "/api/photos") return Response.json({ isOn: false, photos: [] });
    if (address === "/api/training") {
      if (method === "PUT") training = { version: training.version + 1, entries: sent.entries };
      return Response.json(training);
    }
    if (method === "GET") return Response.json(log);
    if (address === "/api/dives/regroup") {
      const ids = sent.from.map(({ id }: StoredDive) => id);
      log = [...log.filter(({ id }) => !ids.includes(id)), ...sent.to];
      return Response.json({});
    }
    if (method === "POST") {
      log.push(...sent.dives);
      return Response.json({ added: sent.dives.map(({ id }: StoredDive) => id) });
    }
    const id = address.split("/").at(-1);
    if (method === "DELETE") log = log.filter((one) => one.id !== id);
    else
      log = log.map((one) => (one.id === id ? { ...one, version: 2, fields: sent.fields } : one));
    return Response.json({ version: 2 });
  });
  window.scrollTo = () => {};
  HTMLCanvasElement.prototype.getContext = () => null;
  Element.prototype.scrollIntoView = () => {};
  Element.prototype.checkVisibility = () => true;
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("going back", () => {
  it("leads from a dive to the list as it was searched", async () => {
    const user = open("/dives?q=reef");
    await click(user, "link", /reef.*Bonaire/);
    await arriveAt("/dives/reef");
    const depth = window.history.state.depth;
    await click(user, "link", "Back to the list");
    await arriveAt("/dives?q=reef");
    expect(window.history.state.depth).toBe(depth - 1);
  });

  it("leads to the list from a dive that was opened by itself", async () => {
    const user = open("/dives/reef");
    await screen.findByRole("heading", { name: "reef" });
    await click(user, "link", "All dives");
    await arriveAt("/dives");
  });

  it("leads from a dive to the animal it was opened from", async () => {
    const user = open("/wildlife?animal=Seahorse");
    await click(user, "link", /^reef/);
    await click(user, "link", "Back to Seahorse");
    await arriveAt("/wildlife?animal=Seahorse");
  });

  it("skips the form after a dive was added", async () => {
    const user = open("/wildlife");
    await click(user, "link", "Add dive");
    await user.type(await screen.findByLabelText("Dive site"), "New");
    await click(user, "button", "Save dive");
    await waitFor(() => expect(at()).toMatch(/^\/dives\/[^/]{36}$/));
    await back("/wildlife");
  });

  it("skips the form after a dive was changed, and doesn't show the dive twice", async () => {
    const user = open("/dives");
    await click(user, "link", /reef.*Bonaire/);
    await click(user, "link", "Edit");
    await user.type(await screen.findByLabelText("Dive site"), "!");
    await click(user, "button", "Save dive");
    await arriveAt("/dives/reef");
    await screen.findByRole("heading", { name: "reef!" });
    await back("/dives");
  });

  it("returns to the code that lacked something", async () => {
    const user = open("/dives/reef/code");
    await click(user, "link", "Edit the dive");
    await user.type(await screen.findByLabelText("Dive site"), "!");
    await click(user, "button", "Save dive");
    await arriveAt("/dives/reef/code");
  });

  it("skips every page of a dive that was deleted", async () => {
    vi.stubGlobal("confirm", () => true);
    const user = open("/dives?q=reef");
    await click(user, "link", /reef.*Bonaire/);
    await click(user, "link", "Edit");
    await click(user, "button", "Delete dive");
    await arriveAt("/dives?q=reef");
  });

  it("skips the form of a training, and the page of one that was deleted", async () => {
    vi.stubGlobal("confirm", () => true);
    const user = open("/training");
    await click(user, "link", "First course");
    await click(user, "link", "Edit");
    await user.type(await screen.findByLabelText("Agency"), "SSI");
    await click(user, "button", "Save");
    await arriveAt("/training/first");
    await click(user, "link", "Edit");
    await click(user, "button", "Delete");
    await arriveAt("/training");
    expect(window.history.state.depth).toBe(0);
  });

  it("asks before the browser's button loses what was typed", async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    const user = open("/dives");
    await click(user, "link", "Add dive");
    const site = await screen.findByLabelText<HTMLTextAreaElement>("Dive site");
    await user.type(site, "New");
    window.history.back();
    await waitFor(() => expect(confirm).toHaveBeenCalledWith("Leave without saving this dive?"));
    await arriveAt("/dives/new");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Dive site")).toBe(site);
    expect(site.value).toBe("New");
    confirm.mockReturnValue(true);
    await back("/dives");
    await screen.findByRole("heading", { name: "2 dives" });
    expect(confirm).toHaveBeenCalledTimes(2);
  });

  it("never leads to a dive that was deleted, also if nothing came before it", async () => {
    vi.stubGlobal("confirm", () => true);
    const user = open("/dives/reef");
    await click(user, "link", "Edit");
    await click(user, "button", "Delete dive");
    await arriveAt("/dives");
    expect(window.history.state.depth).toBe(0);
  });

  it("skips a deleted dive further back", async () => {
    vi.stubGlobal("confirm", () => true);
    const user = open("/wildlife");
    await click(user, "link", "Dives");
    await click(user, "link", /reef.*Bonaire/);
    await click(user, "link", "Dives");
    await click(user, "link", /reef.*Bonaire/);
    await click(user, "link", "Edit");
    await click(user, "button", "Delete dive");
    await arriveAt("/dives");
    expect(window.history.state.depth).toBe(3);
    window.history.back();
    await waitFor(() => expect(window.history.state.depth).toBe(1));
    expect(at()).toBe("/dives");
  });

  it("goes back once for a double tap, also when the next page has a button there too", async () => {
    const user = open("/wildlife");
    await click(user, "link", /^Seahorse/);
    await click(user, "link", /^reef/);
    await arriveAt("/dives/reef");
    (await screen.findByRole("link", { name: "Back to Seahorse" })).click();
    await arriveAt("/wildlife?animal=Seahorse");
    const next = await screen.findByRole("link", { name: "All wildlife" });
    next.click();
    await new Promise((done) => setTimeout(done, 50));
    expect(at()).toBe("/wildlife?animal=Seahorse");
    await new Promise((done) => setTimeout(done, 400));
    next.click();
    await arriveAt("/wildlife");
  });

  it("never links to another website", async () => {
    window.history.pushState(null, "", "/");
    window.history.pushState(null, "", `${window.location.origin}//evil.example/x`);
    render(<App />);
    await click(userEvent.setup(), "link", "Add dive");
    const link = await screen.findByRole("link", { name: "Back" });
    expect(link.getAttribute("href")).toBe("/evil.example/x");
  });

  it("skips a dive that became part of another", async () => {
    log = [
      { id: "one", version: 1, fields: { siteName: "One", date: "2020-01-01" }, sources: [] },
      {
        id: "two",
        version: 1,
        fields: { siteName: "Two", date: "2020-01-01", place: "Here", notes: "More" },
        sources: [],
      },
    ];
    const user = open("/dives");
    await click(user, "link", /^One/);
    await click(user, "link", "Compare with that day");
    await click(user, "button", "Same dive");
    await screen.findByText(/^Now one dive/);
    expect(screen.getByRole("link", { name: "All dives" })).toBeTruthy();
    window.history.back();
    await arriveAt("/dives");
  });
});

describe("going back on the globe", () => {
  it("zooms out a step at a time", async () => {
    const user = open("/");
    await click(user, "button", /^Bonaire/);
    await arriveAt("/?place=Bonaire");
    await click(user, "button", "Larger map");
    await arriveAt("/?place=Bonaire&map=large");
    await back("/?place=Bonaire");
    await back("/");
    await screen.findByRole("button", { name: /^Bonaire/ });
  });

  it("goes back for real with its own buttons", async () => {
    const user = open("/");
    await click(user, "button", /^Bonaire/);
    await click(user, "button", "All places");
    await arriveAt("/");
    expect(window.history.state.depth).toBe(0);
  });

  it("closes the form for a name first, and asks if something was typed", async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    const user = open("/");
    await click(user, "button", /^Bonaire/);
    await click(user, "button", "Rename or combine");
    await user.type(screen.getByLabelText("Name"), "!");
    await click(user, "button", "Larger map");
    await arriveAt("/?place=Bonaire&edit=1&map=large");
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLTextAreaElement>("Name").value).toBe("Bonaire!");
    await click(user, "button", "Smaller map");
    await arriveAt("/?place=Bonaire&edit=1");
    window.history.back();
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(1));
    await arriveAt("/?place=Bonaire&edit=1");
    await click(user, "button", "Cancel");
    await arriveAt("/?place=Bonaire");
    await back("/");
  });

  it("leads back to the dive whose route was looked at", async () => {
    const user = open("/dives/reef");
    await click(user, "link", "See it on the map");
    await arriveAt("/?dive=reef");
    await click(user, "button", "Back to the dive");
    await arriveAt("/dives/reef");
    await new Promise((done) => setTimeout(done, 400));
    await click(user, "link", "All dives");
    await arriveAt("/dives");
  });

  it("doesn't make the map larger again, and shows only the map in the larger one", async () => {
    const user = open("/");
    await screen.findByRole("button", { name: /^Bonaire/ });
    await click(user, "button", "Larger map");
    await arriveAt("/?map=large");
    expect(document.querySelector(".globe-large.globe-overview")).toBeTruthy();
    await click(user, "button", /^Bonaire/);
    await click(user, "button", "Smaller map");
    await arriveAt("/?place=Bonaire");
    await back("/");
  });

  it("leads back to the dive from the larger map too", async () => {
    const user = open("/dives/reef");
    await click(user, "link", "See it on the map");
    await click(user, "button", "Larger map");
    await click(user, "button", "Back to the dive");
    await arriveAt("/dives/reef");
    expect(window.history.state.depth).toBe(0);
  });

  it("keeps the name being typed, and asks about it, when the map is made smaller", async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    const user = open("/?map=large");
    await click(user, "button", /^Bonaire/);
    await click(user, "button", "Rename or combine");
    await user.type(screen.getByLabelText("Name"), "!");
    await click(user, "button", "Smaller map");
    await arriveAt("/?place=Bonaire&edit=1");
    expect(window.history.state.depth).toBe(0);
    expect(confirm).not.toHaveBeenCalled();
    expect(screen.getByLabelText<HTMLTextAreaElement>("Name").value).toBe("Bonaire!");
    await user.click(screen.getByRole("link", { name: "Dives" }));
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("skips a place whose only dive was deleted", async () => {
    vi.stubGlobal("confirm", () => true);
    const user = open("/");
    await click(user, "button", /^Bonaire/);
    await click(user, "link", /^reef/);
    await click(user, "link", "Edit");
    await click(user, "button", "Delete dive");
    await arriveAt("/");
    expect(window.history.state.depth).toBe(0);
  });
});
