// @vitest-environment jsdom
import { gzipSync } from "node:zlib";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { DiveFields } from "../core/dive";
import type { Position } from "../core/places";
import type { Series, StoredDive } from "../core/source";
import { App } from "./App";

// The whole app in a stand-in for a browser, with a stand-in for the log behind it. The real API has
// its own tests, in src/server.

let log: StoredDive[];
let calls: string[];
const siteTable = [
  "name\tplace\tcountry\tlatitude\tlongitude\tother names",
  "Salt Pier\tBonaire\tCaribbean Netherlands\t12.0836\t-68.2836\t",
  "SS Thistlegorm\tSouth Sinai\tEgypt\t27.81409\t33.92005\t",
].join("\n");
/** What the log answers instead, for as long as it is set. */
let instead: (() => Response | Promise<Response>) | undefined;
/** Holds back answers until it is called. */
let hold: Promise<void> | undefined;

const dive = (id: string, fields: DiveFields): StoredDive => ({
  id,
  version: 1,
  fields,
  sources: [],
});

const answer = vi.fn(async (address: string, { method = "GET", body }: RequestInit = {}) => {
  calls.push(`${method} ${address}`);
  if (address.endsWith(".tsv")) return new Response(siteTable);
  await hold;
  if (instead) return instead();
  const sent = body ? JSON.parse(String(body)) : undefined;
  if (method === "GET") return Response.json(log);
  if (method === "POST") {
    const added = dive(`dive-${log.length + 1}`, sent);
    log.push(added);
    return Response.json(added, { status: 201 });
  }
  const id = address.split("/").at(-1);
  const old = log.find((one) => one.id === id);
  if (!old) return Response.json({ error: "It's gone." }, { status: 404 });
  if (old.version !== sent.version) {
    return Response.json({ error: "This dive was changed somewhere else." }, { status: 409 });
  }
  const now = { ...old, version: old.version + 1, fields: sent.fields };
  log = log.map((one) => (one === old ? now : one));
  return Response.json({ version: now.version });
});

const open = (path: string) => {
  window.history.replaceState(null, "", path);
  render(<App />);
  return userEvent.setup();
};
const sent = (method: string) => calls.filter((call) => call.startsWith(method));

beforeEach(() => {
  log = [dive("reef", { siteName: "Salt Pier", place: "Bonaire", maxDepthMeters: 17.8 })];
  calls = [];
  instead = undefined;
  hold = undefined;
  vi.stubGlobal("fetch", answer);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  window.scrollTo = () => {};
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("adding a dive", () => {
  it("saves one with nothing filled in, and shows it", async () => {
    const user = open("/dives/new");
    await user.click(await screen.findByRole("button", { name: "Save dive" }));
    await waitFor(() => expect(window.location.pathname).toBe("/dives/dive-2"));
    expect(log[1]?.fields).toEqual({});
  });

  it("saves once, however often it is pressed", async () => {
    let release = () => {};
    const user = open("/dives/new");
    await user.type(await screen.findByLabelText("Dive site"), "Karpata");
    hold = new Promise((done) => {
      release = done;
    });
    const button = screen.getByRole("button", { name: "Save dive" });
    fireEvent.click(button);
    fireEvent.click(button);
    await user.type(screen.getByLabelText("Dive site"), "{Enter}");
    release();
    await waitFor(() => expect(window.location.pathname).toBe("/dives/dive-2"));
    expect(sent("POST")).toHaveLength(1);
  });

  it("doesn't drop a half-typed time without a word", async () => {
    const user = open("/dives/new");
    const time = await screen.findByLabelText<HTMLInputElement>("Time in, at the dive site");
    // What a browser reports for "09:--". Its value reads as empty.
    Object.defineProperty(time, "validity", { value: { badInput: true } });
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    expect(screen.getByText("Finish the time, or clear it.")).toBeTruthy();
    await waitFor(() => expect(document.activeElement).toBe(time));
    expect(sent("POST")).toHaveLength(0);
  });

  it("keeps what was typed when saving fails, and can try again", async () => {
    const user = open("/dives/new");
    await user.type(await screen.findByLabelText("Dive site"), "Karpata");
    instead = () => Promise.reject(new TypeError("offline"));
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the log");
    instead = undefined;
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    await waitFor(() => expect(log[1]?.fields).toEqual({ siteName: "Karpata" }));
  });

  it("fills in a site dived before", async () => {
    const user = open("/dives/new");
    await user.type(await screen.findByLabelText("Dive site"), "pier");
    await user.click(await screen.findByRole("button", { name: "Salt Pier, Bonaire" }));
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    await waitFor(() => {
      expect(log[1]?.fields).toEqual({ siteName: "Salt Pier", place: "Bonaire" });
    });
  });
});

// The map needs a graphics card. This one only knows where it was sent.
vi.mock("./globe/map", () => ({
  STILL: "",
  createMap: (_box: HTMLElement, center: Position, zoom = 0) => {
    const heard: Record<string, () => void> = {};
    return {
      on: (event: string, listener: () => void) => {
        heard[event] = listener;
      },
      getCenter: () => ({ wrap: () => ({ lng: center[0], lat: center[1] }) }),
      getZoom: () => zoom,
      getCanvas: () => document.createElement("canvas"),
      jumpTo: (to: { center: Position; zoom: number }) => {
        ({ center, zoom } = to);
        heard.moveend?.();
      },
      remove: () => {},
    };
  },
}));

describe("training dives", () => {
  it("marks one in the form, and shows only those in the list", async () => {
    const user = open("/dives/reef/edit");
    expect(screen.queryByRole("button", { name: "Training" })).toBeNull();
    await screen.findByDisplayValue("Salt Pier");
    const purpose = screen.getByLabelText("Training or fun");
    expect(screen.queryByLabelText("Course")).toBeNull();
    await user.selectOptions(purpose, "Training");
    await user.type(await screen.findByLabelText("Course"), "Rescue Diver");
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    expect(await screen.findByText("Training: Rescue Diver")).toBeTruthy();
    expect(log[0]?.fields).toMatchObject({ purpose: "training", course: "Rescue Diver" });

    cleanup();
    log.push(dive("wreck", { siteName: "Hilma Hooker" }), dive("wall", { purpose: "fun" }));
    open("/dives");
    expect(await screen.findByText("3 dives")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Training" }));
    expect(await screen.findByText("1 dive")).toBeTruthy();
    expect(screen.getByRole("link", { name: /Salt Pier\s*Training: Rescue Diver/ })).toBeTruthy();
    expect(window.location.search).toBe("?for=training");
    await user.click(screen.getByRole("button", { name: "Any kind" }));
    expect(await screen.findByText("3 dives")).toBeTruthy();
  });

  it("doesn't offer to choose while no dive is training", async () => {
    open("/dives");
    expect(await screen.findByText("1 dive")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Any kind" })).toBeNull();
  });
});

describe("the database of dive sites", () => {
  // Not in the stand-in for a browser.
  Element.prototype.scrollIntoView = () => {};

  it("fills in a site by its name, and keeps the place that was typed", async () => {
    const user = open("/dives/new");
    await user.type(await screen.findByLabelText("Island, town or area"), "Red Sea");
    await user.type(screen.getByLabelText("Dive site"), "thistle");
    await user.click(await screen.findByRole("button", { name: /^SS Thistlegorm/ }));
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    await waitFor(() => {
      expect(log[1]?.fields).toEqual({
        siteName: "SS Thistlegorm",
        place: "Red Sea",
        country: "Egypt",
        latitude: 27.81409,
        longitude: 33.92005,
      });
    });
  });

  it("doesn't put a site in a place that is in another country", async () => {
    const user = open("/dives/new");
    await user.type(await screen.findByLabelText("Island, town or area"), "Bonaire");
    await user.type(screen.getByLabelText("Dive site"), "thistle");
    await user.click(await screen.findByRole("button", { name: /^SS Thistlegorm/ }));
    expect(screen.getByLabelText<HTMLTextAreaElement>("Island, town or area").value).toBe(
      "South Sinai",
    );
  });

  it("offers a site dived before only once, and credits the others", async () => {
    log = [dive("reef", { siteName: "Salt Pier", latitude: 12.0836, longitude: -68.2836 })];
    const user = open("/dives/new");
    const site = await screen.findByLabelText("Dive site");
    await user.type(site, "thistle");
    await screen.findByRole("link", { name: /OpenDiving Commons/ });
    await user.clear(site);
    await user.type(site, "salt");
    expect(await screen.findAllByRole("button", { name: /^Salt Pier/ })).toHaveLength(1);
  });

  it("puts a dive where the site is known to be", async () => {
    log = [dive("wreck", { siteName: "Thistlegorm" })];
    const user = open("/dives/place");
    await user.click(await screen.findByRole("button", { name: /^SS Thistlegorm/ }));
    const place = screen.getByRole("button", { name: "Place it" });
    await waitFor(() => expect(place.getAttribute("aria-disabled")).toBe("false"));
    await user.click(place);
    await waitFor(() => {
      expect(log[0]?.fields).toMatchObject({ latitude: 27.81409, longitude: 33.92005 });
    });
  });

  it("goes to a place by its name, but takes only a spot for an answer", async () => {
    log = [dive("reef", { siteName: "Somewhere", place: "Bonaire" })];
    const found = (name: string, half: number) => ({
      display_name: name,
      lat: "12.2",
      lon: "-68.3",
      boundingbox: [12.2 - half, 12.2 + half, -68.3 - half, -68.3 + half].map(String),
    });
    const user = open("/dives/place");
    const place = await screen.findByRole("button", { name: "Place it" });
    const search = await screen.findByRole("searchbox", { name: "Go to a place" });
    expect(search).toHaveProperty("value", "Bonaire");
    // Nothing is sent before it is asked for.
    expect(calls.filter((call) => call.includes("nominatim"))).toEqual([]);
    instead = () => Response.json([found("The island", 0.1), found("The jetty", 0.0001)]);
    await user.click(screen.getByRole("button", { name: "Search" }));
    const island = await screen.findByRole("button", { name: "The island" });
    instead = undefined;
    expect(calls.filter((call) => call.includes("q=Bonaire"))).toHaveLength(1);
    // It wants to know which app asks, but not from which page.
    expect(answer.mock.lastCall?.[1]).toMatchObject({ referrerPolicy: "strict-origin" });
    await user.click(island);
    await screen.findByText(/^Move the map, and zoom in or tap/);
    expect(place.getAttribute("aria-disabled")).toBe("true");
    await user.click(screen.getByRole("button", { name: "The jetty" }));
    await waitFor(() => expect(place.getAttribute("aria-disabled")).toBe("false"));
    await user.click(place);
    await waitFor(() => {
      expect(log[0]?.fields).toMatchObject({ latitude: 12.2, longitude: -68.3 });
    });
  });

  it("asks no more than one question a second, also from the next dive", async () => {
    log = [dive("reef", { siteName: "Here" }), dive("wall", { siteName: "There" })];
    const asked: number[] = [];
    const user = open("/dives/place");
    const search = async (text: string) => {
      const field = await screen.findByRole("searchbox", { name: "Go to a place" });
      await user.clear(field);
      await user.type(field, `${text}{Enter}`);
    };
    await screen.findByText(/^Search for a place below the map/);
    instead = () => {
      asked.push(Date.now());
      return Response.json([]);
    };
    await search("Bonaire");
    await waitFor(() => expect(asked).toHaveLength(1), { timeout: 3000 });
    await search("Gozo");
    await user.click(screen.getByRole("button", { name: "Skip" }));
    await search("Dahab");
    await waitFor(() => expect(asked).toHaveLength(2), { timeout: 3000 });
    expect((asked[1] ?? 0) - (asked[0] ?? 0)).toBeGreaterThanOrEqual(990);
    // The question that was still waiting when its dive was skipped is never sent.
    expect(calls.filter((call) => call.includes("q=Gozo"))).toEqual([]);
  });

  it("takes a known site for an answer where the map already was", async () => {
    const at = { latitude: 27.81409, longitude: 33.92005 };
    const where = { place: "Red Sea", country: "Egypt" };
    log = [
      dive("placed", { siteName: "SS Thistlegorm", ...where, ...at }),
      dive("wreck", { siteName: "Thistlegorm", ...where }),
    ];
    const user = open("/dives/place");
    const place = await screen.findByRole("button", { name: "Place it" });
    const known = await screen.findByRole("button", { name: /^SS Thistlegorm/ });
    expect(place.getAttribute("aria-disabled")).toBe("true");
    await user.click(known);
    await waitFor(() => expect(place.getAttribute("aria-disabled")).toBe("false"));
    await user.click(place);
    await waitFor(() => expect(log[1]?.fields).toMatchObject(at));
  });

  it("offers the sites around a dive that came without a name", async () => {
    log = [dive("watch", { latitude: 12.0851, longitude: -68.2829, maxDepthMeters: 14 })];
    const user = open("/dives/watch/edit");
    await user.click(await screen.findByRole("button", { name: /^Salt Pier/ }));
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    await waitFor(() => {
      expect(log[0]?.fields).toMatchObject({ siteName: "Salt Pier", latitude: 12.0851 });
    });
  });
});

describe("editing a dive", () => {
  const edit = async () => {
    const user = open("/dives/reef/edit");
    const site = await screen.findByDisplayValue("Salt Pier");
    await user.clear(site);
    await user.type(site, "Town Pier");
    return user;
  };

  it("never saves over a newer version", async () => {
    const user = await edit();
    log = log.map((one) => ({ ...one, version: 2, fields: { siteName: "Changed elsewhere" } }));
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    expect((await screen.findByRole("alert")).textContent).toContain("changed somewhere else");
    // The log has been loaded again by now, with the newer version.
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    await waitFor(() => expect(sent("PUT")).toHaveLength(2));
    await screen.findByRole("alert");
    expect(log[0]?.fields.siteName).toBe("Changed elsewhere");
    // What was typed is still there to copy.
    expect(screen.getByDisplayValue("Town Pier")).toBeTruthy();
  });

  const warnsOnClosing = () => {
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    return closing.defaultPrevented;
  };

  it("asks before leaving with unsaved changes, and not after saving", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = await edit();
    await user.click(screen.getByRole("link", { name: "Dives" }));
    expect(window.location.pathname).toBe("/dives/reef/edit");
    expect(warnsOnClosing()).toBe(true);

    await user.click(screen.getByRole("button", { name: "Save dive" }));
    await screen.findByRole("heading", { name: "Town Pier" });
    expect(warnsOnClosing()).toBe(false);
    await user.click(screen.getByRole("link", { name: "Dives" }));
    expect(window.location.pathname).toBe("/dives");
    expect(confirm).toHaveBeenCalledTimes(1);
  });

  it("leaves without saving if that is confirmed", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = await edit();
    await user.click(screen.getByRole("link", { name: "Dives" }));
    expect(window.location.pathname).toBe("/dives");
    expect(sent("PUT")).toHaveLength(0);
  });
});

describe("when the log can't be loaded", () => {
  it.each([
    "/",
    "/dives",
    "/dives/compare",
    "/dives/place",
    "/dives/reef",
    "/dives/reef/edit",
    "/dives/reef/code",
    "/import",
    "/nowhere",
  ])("says so on %s, tries again, and hands over the keyboard focus", async (path) => {
    instead = () => Response.json({ error: "Not now." }, { status: 500 });
    const user = open(path);
    const button = await screen.findByRole("button", { name: "Try again" });
    await user.click(button);
    await screen.findByText("Not now.");
    // While it tries, a browser would take the focus from a disabled button. jsdom doesn't.
    let release = () => {};
    hold = new Promise((done) => {
      release = done;
    });
    await user.keyboard("{Enter}");
    expect(button.hasAttribute("disabled")).toBe(false);
    release();
    hold = undefined;
    await screen.findByText("Not now.");
    expect(document.activeElement).toBe(button);

    instead = undefined;
    await user.keyboard("{Enter}");
    await waitFor(() => expect(screen.queryByText("Not now.")).toBeNull());
    await waitFor(() => expect(document.activeElement?.tagName).toBe("H1"));
  });
});

describe("a dive from a watch", () => {
  const realFetch = globalThis.fetch;
  const seconds = [0, 60, 600, 1200, 1500, 1680, 1740];
  const depthMeters = { seconds, values: [0, 12, 20, 14, 5, 5, 0] };
  const route = { seconds, east: [0, 1, 2, 3, 4, 5, 6], north: [0, 1, 2, 3, 2, 1, 0] };

  const show = async (series: Series) => {
    const id = "00000000-0000-4000-8000-000000000001";
    log = [
      {
        ...dive("watch", {}),
        sources: [{ id, kind: "suunto", key: "SYNTHETIC-0001", fields: { maxDepthMeters: 20 } }],
      },
    ];
    const packed = gzipSync(JSON.stringify(series)).toString("base64");
    answer.mockImplementationOnce(async () => Response.json(log));
    answer.mockImplementationOnce(async () => Response.json({ series: packed }));
    // Unpacking starts with this.
    answer.mockImplementationOnce(async (address) => realFetch(address));
    open("/dives/watch");
    return screen.findByRole("slider");
  };

  it("shows the safety stop, the no-deco time at each moment and the length of the route", async () => {
    const slider = await show({
      depthMeters,
      route,
      routeMeters: 351.4,
      noDecoSeconds: { seconds: seconds.slice(1, -1), values: [6000, 1500, 2400, 6000, 6000] },
      safetyStops: [{ from: 1500, to: 1680 }],
    });
    expect(screen.getByText(/Safety stop/).textContent).toBe("Safety stop 3 min");
    expect(screen.getByText("Route 351 m")).toBeTruthy();
    // The deepest moment comes first.
    expect(screen.getByText("No-deco time 25 min")).toBeTruthy();
    expect(slider.getAttribute("aria-valuetext")).toContain("no-deco time 25 min");
    fireEvent.change(slider, { target: { value: "60" } });
    expect(screen.getByText("No-deco time over 99 min")).toBeTruthy();
    fireEvent.change(slider, { target: { value: "1740" } });
    expect(screen.queryByText(/No-deco time/)).toBeNull();
  });

  it("doesn't round a very short stop down to nothing", async () => {
    await show({ depthMeters, safetyStops: [{ from: 1500, to: 1520 }] });
    expect(screen.getByText(/Safety stop/).textContent).toBe("Safety stop under 1 min");
  });

  it("says nothing about them when the watch didn't", async () => {
    await show({ depthMeters, route });
    expect(screen.queryByText(/Safety stop|No-deco|^Route/)).toBeNull();
  });
});
