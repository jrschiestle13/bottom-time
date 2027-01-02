// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import {
  act,
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { encode } from "uqr";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { animalKey, withFavourite } from "../core/animals";
import { writeBackup } from "../core/backup";
import type { DiveFields } from "../core/dive";
import { type Credit, readPhoto } from "../core/photos";
import type { Position } from "../core/places";
import { readFile } from "../core/read";
import type { Found, Series, SourceFiles, StoredDive } from "../core/source";
import { ZipWriter } from "../core/zip";
import { App } from "./App";
import type { Photos, Places, Training } from "./api";
import { fakeCaches } from "./fake-caches";
import * as packing from "./pack";
import * as pictures from "./pictures";
import { followTheme } from "./theme";

// A busy computer can take longer than the usual second.
configure({ asyncUtilTimeout: 3000 });

// The whole app in a stand-in for a browser, with a stand-in for the log behind it. The real API has
// its own tests, in src/server.

const suuntoFile = readFileSync("fixtures/suunto/kona-night-tomorrow-in-utc.json", "utf8");

/** The log has the readings of that file too. */
const keepsReadings = () => {
  const { found } = readFile(suuntoFile) as { found: [Found] };
  vi.spyOn(packing, "unpack").mockResolvedValue(JSON.stringify(found[0].series));
  stored = { original: "H4sI", series: "H4sI" };
};
const suuntoSource = () => (readFile(suuntoFile) as { found: [Found] }).found[0].source;
const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 1]);
let log: StoredDive[];
let places: Places;
let photos: Photos;
let training: Training;
let calls: string[];
const siteTable = [
  "name\tplace\tcountry\tlatitude\tlongitude\tother names",
  "Salt Pier\tBonaire\tCaribbean Netherlands\t12.0836\t-68.2836\t",
  "SS Thistlegorm\tSouth Sinai\tEgypt\t27.81409\t33.92005\t",
].join("\n");
/** The files of every import. */
let stored: SourceFiles;
/** Photos that it refuses to take or show, and the status it says so with. */
const refusedPhotos = new Map<string, number>();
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
  if (address.startsWith("/api/photos/")) {
    const id = address.split("/")[3] as string;
    if (instead) return instead();
    const refused = refusedPhotos.get(id);
    if (refused) return Response.json({ error: "No." }, { status: refused });
    if (method === "GET") return new Response(jpeg);
    if (method === "DELETE") photos.photos = photos.photos.filter((one) => one.id !== id);
    else if (address.endsWith("/animals")) {
      const { animals } = JSON.parse(String(body));
      photos.photos = photos.photos.map((photo) => {
        if (photo.id !== id) return photo;
        const { animals: _, ...one } = photo;
        return { ...one, ...(animals.length > 0 && { animals }) };
      });
    } else if (address.endsWith("/favourite")) {
      const { animal, isFavourite } = JSON.parse(String(body));
      const favourite = isFavourite ? id : undefined;
      photos.photos = withFavourite(photos.photos, animalKey(animal), favourite);
    } else {
      const sent = new Uint8Array(await (body as unknown as Blob).arrayBuffer());
      photos.photos.push((readPhoto(id, sent) as NonNullable<ReturnType<typeof readPhoto>>).photo);
    }
    return new Response(null, { status: 204 });
  }
  // Loaded together with the dives, so what these tests answer instead is about the dives.
  if (method === "GET" && address === "/api/places") return Response.json(places);
  if (method === "GET" && address === "/api/photos") return Response.json(photos);
  if (method === "GET" && address === "/api/training") return Response.json(training);
  if (instead) return instead();
  const sent = body ? JSON.parse(String(body)) : undefined;
  if (address.includes("/sources/")) return Response.json(stored);
  if (address === "/api/places") {
    if (sent.version !== places.version) {
      return Response.json({ error: "The places were changed somewhere else." }, { status: 409 });
    }
    places = { version: places.version + 1, groups: sent.groups };
    return Response.json({ version: places.version });
  }
  if (address === "/api/training") {
    if (sent.version !== training.version) {
      return Response.json({ error: "Your training was changed somewhere else." }, { status: 409 });
    }
    training = { version: training.version + 1, entries: sent.entries };
    return Response.json({ version: training.version });
  }
  if (method === "GET") return Response.json(log);
  if (method === "POST") {
    const added = sent.dives.filter((one: StoredDive) => !log.some(({ id }) => id === one.id));
    log.push(...added);
    return Response.json({ added: added.map(({ id }: StoredDive) => id) });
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
/** While editing there are two of these. */
const saveAt = (where: "top" | "bottom") => {
  const buttons = screen.getAllByRole("button", { name: "Save dive" });
  expect(buttons).toHaveLength(2);
  return buttons[where === "top" ? 0 : 1] as HTMLElement;
};
const sent = (method: string) => calls.filter((call) => call.startsWith(method));

beforeEach(() => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  log = [dive("reef", { siteName: "Salt Pier", place: "Bonaire", maxDepthMeters: 17.8 })];
  places = { version: 0, groups: [] };
  photos = { isOn: true, photos: [] };
  training = { version: 0, entries: [] };
  calls = [];
  stored = { original: "" };
  instead = undefined;
  refusedPhotos.clear();
  hold = undefined;
  vi.stubGlobal("fetch", answer);
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: () => {},
    removeEventListener: () => {},
  }));
  window.scrollTo = () => {};
  // Nothing is drawn here, so nothing moves.
  HTMLCanvasElement.prototype.getContext = () => null;
  Element.prototype.scrollIntoView = () => {};
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("a large map", () => {
  const isLarge = () => document.querySelector(".globe-large") !== null;

  it("fills the window", async () => {
    open("/?map=large");
    await screen.findByRole("button", { name: "Smaller map" });
    expect(isLarge()).toBe(true);
  });

  it("doesn't hide the page when it can't be shown", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    map.fails = true;
    try {
      open("/?map=large");
      await screen.findByText("The map can't be shown in this browser.");
      expect(isLarge()).toBe(false);
      expect(document.querySelector("header")?.inert).toBeFalsy();
    } finally {
      map.fails = false;
    }
  });

  it("doesn't hide why the log can't be shown", async () => {
    instead = async () => new Response("", { status: 500 });
    open("/?map=large");
    await screen.findByRole("button", { name: "Try again" });
    expect(isLarge()).toBe(false);
  });
});

describe("the theme", () => {
  let deviceIsDark: boolean;
  let deviceChanged: () => void;
  const shown = () => document.documentElement.dataset.theme;
  const setDevice = (isDark: boolean) => {
    deviceIsDark = isDark;
    act(() => deviceChanged());
  };

  beforeEach(() => {
    deviceIsDark = false;
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query === "(prefers-color-scheme: dark)" && deviceIsDark,
      addEventListener: (_: string, listener: () => void) => {
        if (query === "(prefers-color-scheme: dark)") deviceChanged = listener;
      },
      removeEventListener: () => {},
    }));
    followTheme();
  });

  afterEach(() => {
    localStorage.removeItem("theme");
    delete document.documentElement.dataset.theme;
  });

  it("follows the device until another one is chosen", async () => {
    const user = open("/dives");
    const night = screen.getByRole("switch", { name: "Dark mode", checked: false });
    setDevice(true);
    expect(night.getAttribute("aria-checked")).toBe("true");
    setDevice(false);
    await user.click(night);
    expect(shown()).toBe("dark");
    expect(localStorage.getItem("theme")).toBe("dark");
    setDevice(true);
    setDevice(false);
    expect(shown()).toBe("dark");
  });

  it("slides to the side it is moved to, and the click that ends it changes nothing", () => {
    open("/dives");
    const night = screen.getByRole("switch", { name: "Dark mode" });
    // There are no pointers to capture here.
    night.setPointerCapture = () => {};
    const slide = (from: number, to: number, end = to) => {
      fireEvent.pointerDown(night, { clientX: from });
      fireEvent.pointerMove(night, { clientX: to });
      fireEvent.pointerUp(night, { clientX: end });
      fireEvent.click(night, { detail: 1 });
    };
    slide(10, 50);
    expect(shown()).toBe("dark");
    slide(10, 50);
    expect(shown()).toBe("dark");
    // Taken back before letting go.
    slide(50, 20, 48);
    expect(shown()).toBe("dark");
    slide(50, 10);
    expect(shown()).toBe("light");
    // Hardly moved, so it is a press.
    slide(10, 13);
    expect(shown()).toBe("dark");
    slide(50, 58);
    expect(shown()).toBe("light");
  });

  it("does nothing when another button, or a drag from elsewhere, is let go over it", () => {
    open("/dives");
    const night = screen.getByRole("switch", { name: "Dark mode" });
    night.setPointerCapture = () => {};
    // A press that wasn't quite steady.
    fireEvent.pointerDown(night, { clientX: 10 });
    fireEvent.pointerMove(night, { clientX: 18 });
    fireEvent.pointerUp(night, { clientX: 18 });
    fireEvent.click(night, { detail: 1 });
    expect(shown()).toBe("dark");
    fireEvent.pointerDown(night, { clientX: 18, button: 2 });
    fireEvent.pointerUp(night, { clientX: 18, button: 2 });
    expect(shown()).toBe("dark");
    fireEvent.pointerUp(night, { clientX: 18 });
    expect(shown()).toBe("dark");
  });

  it("slides while the text around it is selected", () => {
    open("/dives");
    const night = screen.getByRole("switch", { name: "Dark mode" });
    // False once the browser may not drag the selection.
    expect(fireEvent.dragStart(night)).toBe(false);
  });

  it("follows the device again once both are the same", async () => {
    const user = open("/dives");
    const night = screen.getByRole("switch", { name: "Dark mode" });
    await user.click(night);
    await user.click(night);
    expect(localStorage.getItem("theme")).toBeNull();
    setDevice(true);
    expect(shown()).toBe("dark");
  });
});

describe("adding a dive", () => {
  it("saves one with nothing filled in, and shows it", async () => {
    const user = open("/dives/new");
    await user.click(await screen.findByRole("button", { name: "Save dive" }));
    await waitFor(() => expect(window.location.pathname).toBe(`/dives/${log[1]?.id}`));
    expect(log[1]?.fields).toEqual({});
    const count = await screen.findByText("2 dives in your log");
    expect(count.getAttribute("role")).toBe("status");
  });

  it("says how many dives there are only right after saving", async () => {
    const user = open("/dives/new");
    await user.click(await screen.findByRole("button", { name: "Save dive" }));
    await screen.findByText("2 dives in your log");
    await user.click(screen.getByRole("link", { name: "Dives" }));
    await user.click(await screen.findByRole("link", { name: /Salt Pier/ }));
    await screen.findByRole("heading", { name: "Salt Pier" });
    expect(screen.queryByText(/in your log/)).toBeNull();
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
    await waitFor(() => expect(window.location.pathname).toBe(`/dives/${log[1]?.id}`));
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

  /** Saves one, but the answer gets lost on the way back. */
  const saveUnheard = async () => {
    const user = open("/dives/new");
    await user.type(await screen.findByLabelText("Dive site"), "Karpata");
    answer.mockImplementationOnce(async (address, init) => {
      await answer(address, init);
      throw new TypeError("Failed to fetch");
    });
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    await screen.findByText(/may not be saved yet/);
    expect(log[1]?.fields).toEqual({ siteName: "Karpata" });
    return user;
  };

  it("adds one dive, with what was changed, when the first answer was lost", async () => {
    const user = await saveUnheard();
    await user.type(screen.getByLabelText("Dive site"), " North");
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    await waitFor(() => expect(window.location.pathname).toBe(`/dives/${log[1]?.id}`));
    expect(log.map(({ fields }) => fields.siteName)).toEqual(["Salt Pier", "Karpata North"]);
  });

  it("doesn't save over what was changed elsewhere after a lost answer", async () => {
    const user = await saveUnheard();
    log = log.map((one, index) =>
      index === 1 ? { ...one, version: 2, fields: { siteName: "Changed elsewhere" } } : one,
    );
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    expect(await screen.findByText(/changed somewhere else/)).toBeTruthy();
    expect(log.map(({ fields }) => fields.siteName)).toEqual(["Salt Pier", "Changed elsewhere"]);
  });

  it("adds two dives with Save and add the next", async () => {
    const user = open("/dives/new");
    await user.type(await screen.findByLabelText("Dive site"), "Karpata");
    await user.click(screen.getByRole("button", { name: "Save and add the next" }));
    await screen.findByText(/^Saved Karpata/);
    await screen.findByText("2 dives in your log");
    await user.type(screen.getByLabelText("Dive site"), "Oil Slick Leap");
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    await waitFor(() => expect(log).toHaveLength(3));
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

// Needs more of the map than the one below has.
const map = vi.hoisted(() => ({ fails: false }));
vi.mock("./globe/Globe", () => ({
  default: () => {
    if (map.fails) throw new Error("No graphics card");
    return null;
  },
}));
// The map needs a graphics card. This one only knows where it was sent.
vi.mock("./globe/map", () => ({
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

describe("the water of a dive without a profile", () => {
  it("has a surface and room for what swims in it", async () => {
    open("/dives/reef");
    await waitFor(() => expect(document.querySelector(".dive-water")).not.toBeNull());
    expect(document.querySelector(".dive-water .waterline")).not.toBeNull();
    expect(document.querySelector(".dive-water .fish-in-water")).not.toBeNull();
  });
});

describe("the columns of dives", () => {
  it("pour down when the page opens, and not again after a search that finds nothing", async () => {
    const user = open("/dives");
    const search = await screen.findByLabelText("Search your dives");
    expect(document.querySelector(".columns-pouring")).not.toBeNull();
    await user.type(search, "zzz");
    await screen.findByText("No dives match.");
    await user.clear(search);
    expect(document.querySelector(".columns")).not.toBeNull();
    expect(document.querySelector(".columns-pouring")).toBeNull();
  });
});

describe("training dives", () => {
  it("marks one in the form, and shows only those in the list", async () => {
    const user = open("/dives/reef/edit");
    expect(screen.queryByRole("button", { name: "Training" })).toBeNull();
    await screen.findByDisplayValue("Salt Pier");
    const purpose = screen.getByLabelText("Training or fun");
    expect(screen.queryByLabelText("Course")).toBeNull();
    await user.selectOptions(purpose, "Training");
    await user.type(await screen.findByLabelText("Course"), "Rescue Diver");
    await user.click(saveAt("bottom"));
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
    await user.click(saveAt("bottom"));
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
    await user.click(saveAt("bottom"));
    expect((await screen.findByRole("alert")).textContent).toContain("changed somewhere else");
    // The log has been loaded again by now, with the newer version.
    await user.click(saveAt("bottom"));
    await waitFor(() => expect(sent("PUT")).toHaveLength(2));
    await screen.findByRole("alert");
    expect(log[0]?.fields.siteName).toBe("Changed elsewhere");
    // What was typed is still there to copy.
    expect(screen.getByDisplayValue("Town Pier")).toBeTruthy();
  });

  it("saves from the top too, and says there what went wrong", async () => {
    const user = await edit();
    const first = await screen.findByDisplayValue("Town Pier");
    const isAboveFields = (one: Element) =>
      Boolean(one.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING);
    instead = () => Promise.reject(new TypeError("offline"));
    await user.click(saveAt("top"));
    expect(isAboveFields(await screen.findByRole("alert"))).toBe(true);
    await user.click(saveAt("bottom"));
    await waitFor(() => expect(isAboveFields(screen.getByRole("alert"))).toBe(false));
    instead = undefined;
    await user.click(saveAt("top"));
    await screen.findByRole("heading", { name: "Town Pier" });
    expect(log[0]?.fields.siteName).toBe("Town Pier");
  });

  it("brings into view what went wrong after Enter in a field", async () => {
    const scrolled: Element[] = [];
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      scrolled.push(this);
    });
    const user = await edit();
    instead = () => Promise.reject(new TypeError("offline"));
    await user.type(screen.getByLabelText("Country"), "{Enter}");
    expect(scrolled).toEqual([await screen.findByRole("alert")]);
    // A mistake is shown rather than the line that says there is one.
    const year = screen.getByLabelText("Year");
    await user.type(year, "99999{Enter}");
    await screen.findByText(/Fix the marked fields/);
    const field = year.closest(".field");
    expect(field?.querySelector(".field-error")).toBeTruthy();
    expect(scrolled.slice(1)).toEqual([field]);
    // Put right by another field, it no longer counts as a mistake.
    await user.clear(year);
    await user.type(year, "2026");
    await user.selectOptions(screen.getByLabelText("Month"), "February");
    await user.type(screen.getByLabelText("Day"), "31{Enter}");
    await screen.findByText(/Fix the marked fields/);
    await user.selectOptions(screen.getByLabelText("Month"), "March");
    await user.type(screen.getByLabelText("Country"), "{Enter}");
    await waitFor(() => expect(scrolled.at(-1)?.textContent).toContain("Can't reach the log"));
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

    await user.click(saveAt("bottom"));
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

describe("without a connection", () => {
  const install = (isInstalled: boolean) => {
    const caches = fakeCaches();
    vi.stubGlobal("caches", caches);
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: isInstalled && query.includes("standalone"),
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    return caches;
  };
  const goOffline = () => {
    instead = () => Promise.reject(new TypeError("offline"));
  };
  /** The app may only start to listen just after the copy shows, so this says it until it is heard. */
  const goOnline = async () => {
    instead = undefined;
    await waitFor(() => {
      window.dispatchEvent(new Event("online"));
      expect(screen.queryByText(/This copy is from/)).toBeNull();
    });
  };
  const reopen = async (path: string) => {
    cleanup();
    return open(path);
  };
  const kept = async (caches: ReturnType<typeof fakeCaches>) =>
    (await (await caches.open("dives")).match("/kept/log"))?.json();

  it("an installed app shows the log as it was, and saves nothing until it is back", async () => {
    const caches = install(true);
    open("/dives");
    await screen.findByText("Salt Pier");
    await waitFor(async () => expect((await kept(caches)).dives).toHaveLength(1));
    goOffline();
    const user = await reopen("/dives/new");
    expect((await screen.findByRole("alert")).textContent).toContain("This copy is from");
    await user.type(await screen.findByLabelText("Dive site"), "Karpata");
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    expect(await screen.findByText(/nothing can be saved/)).toBeTruthy();
    expect(log).toHaveLength(1);
    // Back again, what was typed is still there.
    await goOnline();
    await waitFor(() => expect(screen.queryByText(/This copy is from/)).toBeNull());
    await waitFor(() => expect(screen.queryByText(/Not saved yet/)).toBeNull());
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    await waitFor(() => expect(log[1]?.fields).toEqual({ siteName: "Karpata" }));
    await waitFor(async () => expect((await kept(caches)).dives).toHaveLength(2));
  });

  it("an installed app still has the diver's own names for places", async () => {
    const nobody = { places: [], dives: [] };
    const group = { ...nobody, id: "group", name: "Flamingo island", apart: nobody };
    places = { version: 1, groups: [{ ...group, places: [{ name: "Bonaire" }] }] };
    const caches = install(true);
    open("/dives");
    await screen.findByText("Salt Pier");
    await waitFor(async () => expect((await kept(caches)).places).toEqual(places));
    goOffline();
    await reopen("/dives");
    expect(await screen.findByText(/This copy is from/)).toBeTruthy();
    expect(screen.getByText("Flamingo island")).toBeTruthy();
  });

  it("an installed app waits for the log before it gives up on a place that its copy doesn't have", async () => {
    const caches = install(true);
    open("/dives");
    await screen.findByText("Salt Pier");
    await waitFor(async () => expect((await kept(caches)).dives).toHaveLength(1));
    // Added on another device.
    const fields = { siteName: "Blue Hole", place: "Dahab", latitude: 28.57, longitude: 34.54 };
    log.push({ id: "elsewhere", version: 1, fields, sources: [] });
    goOffline();
    await reopen("/?place=Dahab");
    await screen.findByText(/This copy is from/);
    await new Promise((done) => setTimeout(done, 50));
    expect(window.location.search).toBe("?place=Dahab");
    await goOnline();
    expect(await screen.findByRole("heading", { name: "Dahab" })).toBeTruthy();
  });

  it("an installed app goes back to a dive that its copy doesn't have", async () => {
    const caches = install(true);
    open("/dives");
    await screen.findByText("Salt Pier");
    await waitFor(async () => expect((await kept(caches)).dives).toHaveLength(1));
    goOffline();
    const user = await reopen("/dives/elsewhere");
    await screen.findByText(/This copy is from/);
    await user.click(screen.getAllByRole("link", { name: "Dives" })[0] as HTMLElement);
    await screen.findByText("Salt Pier");
    window.history.back();
    await waitFor(() => expect(screen.queryByText("Salt Pier")).toBeNull());
    expect(window.location.pathname).toBe("/dives/elsewhere");
  });

  it("an installed app still has the certifications", async () => {
    training = { version: 1, entries: [{ id: "a", kind: "earned", name: "Deep Diver" }] };
    const caches = install(true);
    open("/dives");
    await screen.findByText("Salt Pier");
    await waitFor(async () => expect((await kept(caches)).training).toEqual(training));
    goOffline();
    await reopen("/training");
    expect(await screen.findByText(/This copy is from/)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Deep Diver" })).toBeTruthy();
  });

  it("a page in a browser keeps nothing", async () => {
    const caches = install(false);
    open("/dives");
    await screen.findByText("Salt Pier");
    expect(await caches.keys()).toEqual([]);
    goOffline();
    await reopen("/dives");
    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the log");
  });

  it("asks for the login instead of showing the copy", async () => {
    const caches = install(true);
    open("/dives");
    await waitFor(async () => expect(await kept(caches)).toBeTruthy());
    instead = () => {
      const elsewhere = new Response();
      Object.defineProperty(elsewhere, "type", { value: "opaqueredirect" });
      return elsewhere;
    };
    await reopen("/dives");
    expect(await screen.findByRole("link", { name: "Log in again" })).toBeTruthy();
    expect(screen.queryByText("Salt Pier")).toBeNull();
    // A redirect can only be seen if it isn't followed.
    expect(answer.mock.lastCall?.[1]).toMatchObject({ redirect: "manual" });
  });

  it("keeps what was typed when the login runs out, and goes on after logging in", async () => {
    const user = open("/dives/new");
    await user.type(await screen.findByLabelText("Dive site"), "Karpata");
    instead = () => Response.json({ error: "Not logged in." }, { status: 403 });
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    expect(await screen.findByText(/Not saved yet/)).toBeTruthy();
    const link = await screen.findByRole("link", { name: "Log in again" });
    expect(link.getAttribute("target")).toBe("_blank");
    instead = undefined;
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Log in again" })).toBeNull());
    await waitFor(() => expect(screen.queryByText(/Not saved yet/)).toBeNull());
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    await waitFor(() => expect(log[1]?.fields).toEqual({ siteName: "Karpata" }));
  });

  it("shows the copy when the log is slow, and an old answer never replaces a newer one", async () => {
    const caches = install(true);
    open("/dives");
    await waitFor(async () => expect(await kept(caches)).toBeTruthy());
    const before = Response.json(log);
    let answerLate = () => {};
    instead = () =>
      new Promise((done) => {
        answerLate = () => done(before);
      });
    const user = await reopen("/dives/new");
    await screen.findByText(/This copy is from/, undefined, { timeout: 4500 });
    instead = undefined;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(screen.queryByText(/This copy is from/)).toBeNull());
    await user.click(await screen.findByRole("button", { name: "Save dive" }));
    await waitFor(() => expect(window.location.pathname).toBe(`/dives/${log[1]?.id}`));
    answerLate();
    await new Promise((done) => setTimeout(done, 50));
    expect(screen.queryByText("Nothing here")).toBeNull();
    expect((await kept(caches)).dives).toHaveLength(2);
  }, 10_000);

  it("waits for a slow load instead of starting over when saving", async () => {
    const caches = install(true);
    open("/dives");
    await waitFor(async () => expect(await kept(caches)).toBeTruthy());
    let arrive = () => {};
    instead = () =>
      new Promise((done) => {
        arrive = () => done(Response.json(log));
      });
    const user = await reopen("/dives/new");
    await screen.findByText(/This copy is from/, undefined, { timeout: 4500 });
    const asked = calls.length;
    await user.click(await screen.findByRole("button", { name: "Save dive" }));
    expect(calls).toHaveLength(asked);
    instead = undefined;
    arrive();
    await waitFor(() => expect(window.location.pathname).toBe(`/dives/${log[1]?.id}`));
    expect(calls.slice(asked)).toEqual(["POST /api/dives/add"]);
  }, 10_000);

  it("keeps a dive that is saved while the log is still loading", async () => {
    const early = Response.json(log);
    let arrive = () => {};
    instead = () =>
      new Promise((done) => {
        arrive = () => done(early);
      });
    const user = open("/dives/new");
    await waitFor(() => expect(calls).toContain("GET /api/dives"));
    instead = undefined;
    await user.click(await screen.findByRole("button", { name: "Save dive" }));
    await waitFor(() => expect(log).toHaveLength(2));
    arrive();
    await waitFor(() => expect(calls.filter((call) => call === "GET /api/dives")).toHaveLength(2));
    await waitFor(() => expect(window.location.pathname).toBe(`/dives/${log[1]?.id}`));
    expect(await screen.findByRole("link", { name: "Edit" })).toBeTruthy();
  });

  it("says that a dive may not be saved when no answer comes back", async () => {
    const user = open("/dives/new");
    await screen.findByLabelText("Dive site");
    instead = () => Promise.reject(new TypeError("Failed to fetch"));
    const button = screen.getByRole("button", { name: "Save dive" });
    await user.click(button);
    expect(await screen.findByText(/may not be saved yet/)).toBeTruthy();
    expect(button.ariaDisabled).not.toBe("true");
  });

  it("reads a shared file when nothing can be remembered about it", async () => {
    const caches = install(true);
    const shared = await caches.open("shared");
    await shared.put("/shared/1", new Response(suuntoFile, { headers: { "X-Name": "one.json" } }));
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("full");
    });
    open("/import?shared");
    expect(await screen.findByRole("button", { name: "Add 1 dive" })).toBeTruthy();
  });

  it("keeps the readings of the newest dives, also of those added later, and forgets old ones", async () => {
    const caches = install(true);
    const id = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;
    const withSource = (n: number): StoredDive => ({
      ...dive(`dive-${n}`, {}),
      sources: [{ id: id(n), kind: "suunto", key: `${n}`, fields: {} }],
    });
    log = [withSource(1)];
    const readings = async () =>
      (await (await caches.open("dives")).keys())
        .map(({ url }) => new URL(url).pathname)
        .filter((path) => path.includes("readings"));
    open("/dives");
    await waitFor(async () => expect(await readings()).toEqual([`/kept/readings/${id(1)}`]));
    // Changed elsewhere, and loaded again without starting the app anew.
    log = [withSource(2)];
    await waitFor(async () => expect((await kept(caches)).dives).toHaveLength(1));
    instead = () => Promise.reject(new TypeError("offline"));
    await reopen("/dives");
    await screen.findByText(/This copy is from/);
    await goOnline();
    await waitFor(async () => expect(await readings()).toEqual([`/kept/readings/${id(2)}`]));
    const asked = calls.filter((call) => call.includes("/sources/")).length;
    await reopen("/dives");
    await screen.findAllByRole("link");
    await new Promise((done) => setTimeout(done, 50));
    expect(calls.filter((call) => call.includes("/sources/"))).toHaveLength(asked);
  });

  it("takes a shared file once, and says so when nothing came", async () => {
    const caches = install(true);
    const shared = await caches.open("shared");
    const headers = { "X-Name": "dive%20one.json" };
    await shared.put("/shared/1", new Response("not a dive", { headers }));
    open("/import?shared");
    expect(await screen.findByText("dive one.json")).toBeTruthy();
    await waitFor(async () => expect(await shared.keys()).toEqual([]));
    expect(window.location.search).toBe("");
    await reopen("/import?shared");
    expect(await screen.findByText(/Nothing arrived/)).toBeTruthy();
  });

  it("doesn't read a shared file again that it never got through", async () => {
    const caches = install(true);
    const shared = await caches.open("shared");
    const headers = { "X-Name": "one.json" };
    await shared.put("/shared/1", new Response(suuntoFile, { headers }));
    localStorage.setItem("reading-shared", "/shared/1");
    open("/import?shared");
    expect(await screen.findByText(/Nothing arrived/)).toBeTruthy();
    expect(await shared.keys()).toEqual([]);
    await shared.put("/shared/2", new Response(suuntoFile, { headers }));
    const remember = vi.spyOn(Storage.prototype, "setItem");
    await reopen("/import?shared");
    expect(await screen.findByRole("button", { name: "Add 1 dive" })).toBeTruthy();
    expect(remember).toHaveBeenCalledWith("reading-shared", "/shared/2");
    expect(localStorage.getItem("reading-shared")).toBeNull();
  });

  it("keeps a shared dive while only an old copy says that it is in the log", async () => {
    const caches = install(true);
    keepsReadings();
    log = [{ ...dive("known", {}), sources: [{ ...suuntoSource(), id: "import" }] }];
    open("/dives");
    await waitFor(async () => expect((await kept(caches))?.dives).toHaveLength(1));
    goOffline();
    const shared = await caches.open("shared");
    await shared.put("/shared/1", new Response(suuntoFile, { headers: { "X-Name": "one.json" } }));
    await reopen("/import?shared");
    expect(await screen.findByText("Already in your log.")).toBeTruthy();
    expect(await shared.keys()).toHaveLength(1);
    // Deleted elsewhere since.
    log = [];
    await goOnline();
    expect(await screen.findByRole("button", { name: "Add 1 dive" })).toBeTruthy();
  });

  it("refuses to import on top of a copy, without disturbing the loading, until the log is back", async () => {
    const caches = install(true);
    open("/dives");
    await waitFor(async () => expect(await kept(caches)).toBeTruthy());
    const at = (await kept(caches)).at;
    const shared = await caches.open("shared");
    await shared.put("/shared/1", new Response(suuntoFile, { headers: { "X-Name": "one.json" } }));
    let arrive = () => {};
    instead = () =>
      new Promise((done) => {
        arrive = () => done(Response.json(log));
      });
    const user = await reopen("/import?shared");
    await screen.findByText(/This copy is from/, undefined, { timeout: 4500 });
    const asked = calls.length;
    // Coming back from another app doesn't start it anew either.
    document.dispatchEvent(new Event("visibilitychange"));
    await user.click(await screen.findByRole("button", { name: "Add 1 dive" }));
    expect(
      await screen.findByText(/nothing can be saved/, undefined, { timeout: 4500 }),
    ).toBeTruthy();
    expect(calls).toHaveLength(asked);
    // The copy is as old as it was.
    expect((await kept(caches)).at).toBe(at);
    arrive();
    await waitFor(() => expect(screen.queryByText(/nothing can be saved/)).toBeNull());
  }, 12_000);

  it("takes a refusal that isn't ours for a problem, and not for a lost login", async () => {
    const user = open("/dives/new");
    await screen.findByLabelText("Dive site");
    instead = () => new Response("<h1>Blocked</h1>", { status: 403 });
    await user.click(screen.getByRole("button", { name: "Save dive" }));
    expect(await screen.findByText(/didn't answer properly/)).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Log in again" })).toBeNull();
  });

  it("takes no shared SSI export, since a small one can hold any number of dives", async () => {
    const caches = install(true);
    const shared = await caches.open("shared");
    const file = readFileSync("fixtures/ssi/export.json", "utf8");
    await shared.put("/shared/1", new Response(file, { headers: { "X-Name": "ssi.json" } }));
    open("/import?shared&toomuch");
    expect(await screen.findByText(/An SSI export can't be shared/)).toBeTruthy();
    expect(screen.getByText(/too much at once/)).toBeTruthy();
    await waitFor(async () => expect(await shared.keys()).toEqual([]));
    const chooser = document.querySelector<HTMLInputElement>("input[type=file]");
    if (chooser) await userEvent.upload(chooser, new File([file], "ssi.json"));
    expect(await screen.findByRole("button", { name: /^Add 13/ })).toBeTruthy();
    expect(screen.queryByText(/too much at once/)).toBeNull();
  });

  it("isn't stopped by a shared file that can't be read", async () => {
    const caches = install(true);
    const shared = await caches.open("shared");
    await shared.put("/shared/1", new Response("", { headers: { "X-Name": "%" } }));
    await shared.put("/shared/2", new Response(suuntoFile, { headers: { "X-Name": "one.json" } }));
    open("/import?shared");
    expect(await screen.findByRole("button", { name: "Add 1 dive" })).toBeTruthy();
    expect(await shared.keys()).toHaveLength(1);
  });

  it("keeps a shared dive until it is added or left out", async () => {
    const caches = install(true);
    const shared = await caches.open("shared");
    const headers = { "X-Name": "one.json" };
    await shared.put("/shared/1", new Response(suuntoFile, { headers }));
    open("/import?shared");
    await screen.findByRole("button", { name: "Add 1 dive" });
    // Closed before it was added, and opened again.
    const user = await reopen("/import");
    await screen.findByRole("button", { name: "Add 1 dive" });
    await user.click(screen.getByRole("button", { name: /^Leave out/ }));
    expect(screen.queryByRole("button", { name: /^Add 1 dive/ })).toBeNull();
    await waitFor(async () => expect(await shared.keys()).toEqual([]));
    await user.click(screen.getByRole("button", { name: /^Put back/ }));
    expect(screen.getByRole("button", { name: "Add 1 dive" })).toBeTruthy();
  });

  it("keeps a shared dive that it left out itself until that is answered", async () => {
    const caches = install(true);
    const shared = await caches.open("shared");
    await shared.put("/shared/1", new Response(suuntoFile, { headers: { "X-Name": "one.json" } }));
    keepsReadings();
    const known = { ...suuntoSource(), id: "import" };
    log = [
      { ...dive("known", {}), sources: [{ ...known, fields: { ...known.fields, notes: "Rays" } }] },
    ];
    const user = open("/import?shared");
    await user.click(await screen.findByRole("button", { name: /^Update anyway/ }));
    expect(await shared.keys()).toHaveLength(1);
    await user.click(screen.getByRole("button", { name: /^Leave out/ }));
    await waitFor(async () => expect(await shared.keys()).toEqual([]));
  });

  it("says why adding failed only while there is something to add", async () => {
    const caches = install(true);
    const shared = await caches.open("shared");
    await shared.put("/shared/1", new Response(suuntoFile, { headers: { "X-Name": "one.json" } }));
    const user = open("/import?shared");
    // Here it always does: this stand-in for a browser can't pack a file.
    const add = async () => user.click(await screen.findByRole("button", { name: "Add 1 dive" }));
    const why = () => screen.queryByText(/isn't done yet is still listed/);
    await add();
    await waitFor(() => expect(why()).toBeTruthy());
    await user.click(screen.getByRole("button", { name: /^Leave out/ }));
    await user.click(await screen.findByRole("button", { name: /^Put back/ }));
    await screen.findByRole("button", { name: "Add 1 dive" });
    expect(why()).toBeNull();

    // It was saved after all, and only the answer got lost.
    keepsReadings();
    const { found } = readFile(suuntoFile) as { found: Found[] };
    log = found.map(({ source }) => ({
      ...dive("saved", {}),
      sources: [{ ...source, id: "saved-source" }],
    }));
    await add();
    expect(await screen.findByText("Already in your log.")).toBeTruthy();
    expect(why()).toBeNull();

    // Nor does it come back with the next file.
    const next = readFileSync("fixtures/suunto/silfra-no-tank-no-route.json", "utf8");
    const chooser = document.querySelector('input[type="file"]');
    fireEvent.change(chooser as Element, { target: { files: [new File([next], "two.json")] } });
    await screen.findByText(/^1 dive to add/);
    expect(why()).toBeNull();
  });
});

describe("choosing a file whose dive is in the log", () => {
  const inLog = (fields: DiveFields = suuntoSource().fields) => {
    const known = { ...suuntoSource(), id: "import", fields };
    log = [{ ...dive("known", { notes: "Mantas" }), sources: [known] }];
  };
  const choose = async (text = suuntoFile) => {
    await screen.findByRole("button", { name: /^Choose (?!photo)/ });
    const chooser = document.querySelector('input[type="file"]') as Element;
    fireEvent.change(chooser, { target: { files: [new File([text], "one.json")] } });
  };

  beforeEach(() => {
    // This stand-in for a browser can't pack a file.
    vi.spyOn(packing, "pack").mockResolvedValue("H4sI");
    keepsReadings();
  });

  it("offers to update what an earlier version of the app read less of", async () => {
    const { latitude: _, longitude: __, ...less } = suuntoSource().fields;
    inLog(less);
    const user = open("/import");
    await choose();
    const button = await screen.findByRole("button", { name: "Update 1 dive" });
    const usual = answer.getMockImplementation() as typeof answer;
    answer.mockImplementation(async (address, init) => {
      if (init?.method !== "PUT") return usual(address, init);
      calls.push(`PUT ${address}`);
      inLog();
      return new Response(null, { status: 204 });
    });
    await user.click(button);
    expect(await screen.findByText("1 dive updated.")).toBeTruthy();
    answer.mockImplementation(usual);
    expect(sent("PUT")).toEqual(["PUT /api/sources/import"]);
    expect(sent("POST")).toEqual([]);
  });

  it("asks before leaving only until all is added", async () => {
    log = [];
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = open("/import");
    await choose();
    const button = await screen.findByRole("button", { name: "Add 1 dive" });
    await user.click(screen.getByRole("link", { name: "Dives" }));
    expect(confirm).toHaveBeenCalledOnce();
    // Once it is added, the log takes its time to load again.
    const usual = answer.getMockImplementation() as NonNullable<
      ReturnType<typeof answer.getMockImplementation>
    >;
    answer.mockImplementation(async (address, init) => {
      const response = await usual(address, init);
      if (init?.method === "POST") instead = () => new Promise(() => {});
      return response;
    });
    let release = () => {};
    hold = new Promise((done) => {
      release = done;
    });
    await user.click(button);
    await user.click(screen.getByRole("link", { name: "Dives" }));
    expect(confirm).toHaveBeenLastCalledWith("Leave before this is done?");
    release();
    await user.click(await screen.findByRole("link", { name: "Go to your dives" }));
    answer.mockImplementation(usual);
    expect(confirm).toHaveBeenCalledTimes(2);
    expect(window.location.pathname).toBe("/dives");
  });

  it("offers it when the readings over time are all that differs", async () => {
    inLog();
    vi.spyOn(packing, "unpack").mockResolvedValue("{}");
    open("/import");
    await choose();
    expect(await screen.findByRole("button", { name: "Update 1 dive" })).toBeTruthy();
  });

  it("offers nothing when all is the same, however often, and still sees a change", async () => {
    inLog();
    open("/import");
    for (const _ of [1, 2]) {
      await choose();
      expect(await screen.findByText("Nothing to add.")).toBeTruthy();
      expect(await screen.findAllByText("Already in your log.")).toHaveLength(1);
    }
    const { maxDepthMeters = 0 } = suuntoSource().fields;
    inLog();
    const changed = JSON.parse(suuntoFile);
    changed.DeviceLog.Header.Depth.Max = maxDepthMeters + 1;
    await choose(JSON.stringify(changed));
    expect(await screen.findByRole("button", { name: "Update 1 dive" })).toBeTruthy();
  });

  it("keeps a dive that is waiting, however often its file is chosen", async () => {
    log = [];
    open("/import");
    for (const summary of [
      "1 dive to add.",
      "1 dive to add, 1 skipped.",
      "1 dive to add, 2 skipped.",
    ]) {
      await choose();
      expect(await screen.findByText(summary)).toBeTruthy();
    }
  });

  it("leaves it out at first when something would be lost", async () => {
    inLog({ ...suuntoSource().fields, visibilityMeters: 20 });
    const user = open("/import");
    await choose();
    await screen.findByText(/lacks some of what is there now/);
    expect(screen.queryByRole("button", { name: "Update 1 dive" })).toBeNull();
    await user.click(screen.getByRole("button", { name: /^Update anyway/ }));
    expect(screen.getByRole("button", { name: "Update 1 dive" })).toBeTruthy();
    await user.click(screen.getByRole("button", { name: /^Leave out/ }));
    expect(screen.queryByRole("button", { name: "Update 1 dive" })).toBeNull();
  });

  it("says what would be lost, also beside another doubt", async () => {
    inLog({ ...suuntoSource().fields, visibilityMeters: 20 });
    vi.spyOn(packing, "unpack").mockRejectedValue(new Error("damaged"));
    open("/import");
    await choose();
    // What would be lost is said beside what couldn't be compared.
    await screen.findByText(/couldn't be compared.*lacks some/);
    expect(screen.queryByRole("button", { name: "Update 1 dive" })).toBeNull();
  });

  it("takes a fuller file after one that lacks something", async () => {
    const { latitude: _, longitude: __, ...less } = suuntoSource().fields;
    inLog({ ...less, visibilityMeters: 20 });
    open("/import");
    await choose();
    await screen.findByText(/lacks some of what is there now/);
    await choose();
    await waitFor(() => expect(screen.getAllByText(/lacks some of what/)).toHaveLength(1));
    expect(screen.queryByText("The same dive as another one here.")).toBeNull();
  });

  it("says so when the readings can't be compared", async () => {
    inLog();
    vi.spyOn(packing, "unpack").mockRejectedValue(new Error("damaged"));
    open("/import");
    await choose();
    expect(await screen.findByText(/couldn't be compared/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^(Add|Update) \d/ })).toBeNull();
    // Trying again takes the place of the first try.
    keepsReadings();
    await choose();
    expect(await screen.findByText("Already in your log.")).toBeTruthy();
    expect(screen.queryByText(/couldn't be compared/)).toBeNull();
  });

  it("doesn't offer an update as harmless when the readings can't be compared", async () => {
    const { latitude: _, longitude: __, ...less } = suuntoSource().fields;
    inLog(less);
    vi.spyOn(packing, "unpack").mockRejectedValue(new Error("damaged"));
    open("/import");
    await choose();
    await screen.findByText(/couldn't be compared/);
    expect(screen.queryByRole("button", { name: "Update 1 dive" })).toBeNull();
    expect(screen.getByRole("button", { name: /^Update anyway/ })).toBeTruthy();
  });

  it("warns when the file has a shorter profile", async () => {
    inLog();
    const { found } = readFile(suuntoFile) as { found: Found[] };
    const series = JSON.parse(JSON.stringify(found[0]?.series));
    const [name] = Object.keys(series).filter((key) => Array.isArray(series[key]));
    series[name as string].push(series[name as string].at(-1));
    vi.spyOn(packing, "unpack").mockResolvedValue(JSON.stringify(series));
    open("/import");
    await choose();
    expect(await screen.findByText(/lacks some of what is there now/)).toBeTruthy();
  });

  describe("from SSI", () => {
    const ssiFile = readFileSync("fixtures/ssi/export.json", "utf8");
    const ssiFound = () => (readFile(ssiFile) as { found: Found[] }).found;
    const PIER = "Salt Pier";
    /** All dives of the file but some, which can have an older import instead. */
    const inLogBut = (names: string[], old?: { key: string; fields: DiveFields }) => {
      const known = ssiFound().filter(
        ({ source }) => !names.includes(source.fields.siteName ?? ""),
      );
      log = known.map(({ source }) => ({
        ...dive(`known-${source.key}`, {}),
        sources: [{ ...source, id: `import-${source.key}` }],
      }));
      if (old) {
        log.push({ ...dive("older", {}), sources: [{ ...old, id: "older-import", kind: "ssi" }] });
      }
    };
    const pier = () => ssiFound().find(({ source }) => source.fields.siteName === PIER) as Found;
    /** What an earlier version of the app read of it. */
    const olderPier = () => {
      const { waterType: _, ...fields } = pier().source.fields;
      return { key: pier().formerKey ?? "", fields };
    };
    const press = async (name: RegExp) =>
      userEvent.click(await screen.findByRole("button", { name }));

    const usual = answer.getMockImplementation() as NonNullable<
      ReturnType<typeof answer.getMockImplementation>
    >;
    afterEach(() => {
      answer.mockImplementation(usual);
    });

    it("suggests what was added for a place with a name of the diver's own", async () => {
      inLogBut([PIER]);
      const pier = ssiFound().find(({ source }) => source.fields.siteName === PIER)?.source.fields;
      const { latitude, longitude, date } = pier ?? {};
      log.push(dive("near", { place: "Elsewhere", latitude, longitude, date } as DiveFields));
      const nobody = { places: [], dives: [] };
      const group = { ...nobody, id: "group", name: "Flamingo island", apart: nobody };
      places = { version: 1, groups: [{ ...group, places: [{ name: "Elsewhere" }] }] };
      open("/import");
      await choose(ssiFile);
      expect(screen.queryByRole("button", { name: "Add to Flamingo island" })).toBeNull();
      await press(/^Add 1 dive/);
      await press(/^Add to Flamingo island/);
      expect(await screen.findByText("Added to Flamingo island.")).toBeTruthy();
    });

    it("asks about a dive that may be in the log already", async () => {
      inLogBut([PIER], { key: "2009 ? 12 ?", fields: {} });
      open("/import");
      await choose(ssiFile);
      expect(await screen.findByText(/has an older import from SSI that may be this/)).toBeTruthy();
      expect(await screen.findByText("Nothing to add yet. See below.")).toBeTruthy();
      await press(/^Add anyway/);
      expect(screen.getByText("1 dive to add, 12 skipped.")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Add 1 dive" })).toBeTruthy();
    });

    it("doesn't say that a dive is in the log when another one only has its place", async () => {
      const withoutIds = ssiFile.replaceAll("odin_user_log_id", "unknown_id");
      answer.mockImplementation(async (address, init) =>
        init?.method === "POST" ? Response.json({ added: [] }) : usual(address, init),
      );
      open("/import");
      await choose(withoutIds);
      await press(/^Add 13/);
      expect((await screen.findAllByText(/^Not added. Your log has a dive/)).length).toBe(13);
      expect(screen.queryByText("Already in your log.")).toBeNull();
      expect(screen.getByText("13 dives not added. See below.")).toBeTruthy();
    });

    it("says that a dive is in the log when only the answer to adding it was lost", async () => {
      answer.mockImplementation(async (address, init) => {
        const sent = await usual(address, init);
        return init?.method === "POST" ? Response.json({ added: [] }) : sent;
      });
      open("/import");
      await choose(ssiFile.replaceAll("odin_user_log_id", "unknown_id"));
      await press(/^Add 13/);
      expect(await screen.findAllByText("Already in your log.")).toHaveLength(13);
      expect(screen.queryByText(/^Not added/)).toBeNull();
    });

    it("counts up after a backup has added dives", async () => {
      open("/backup");
      await choose(writeBackup([{ ...dive("lost", {}), sources: [] }], [], [], new Date()));
      expect(await screen.findByText("Added 1 dive.")).toBeTruthy();
      expect(await screen.findByText("2 dives in your log")).toBeTruthy();
    });

    it("counts up nowhere else if the backup page is left meanwhile", async () => {
      let answerNow = () => {};
      const waiting = new Promise<void>((resolve) => {
        answerNow = resolve;
      });
      answer.mockImplementation(async (address, init) => {
        if (init?.method === "POST") await waiting;
        return usual(address, init);
      });
      const user = open("/backup");
      await choose(writeBackup([{ ...dive("lost", {}), sources: [] }], [], [], new Date()));
      await user.click(screen.getByRole("link", { name: "Dives" }));
      answerNow();
      await screen.findByRole("heading", { name: "2 dives" });
      await user.click(screen.getByRole("link", { name: /Salt Pier/ }));
      await screen.findByRole("heading", { name: "Salt Pier" });
      expect(screen.queryByText(/in your log/)).toBeNull();
    });

    it("says so when a backup's dive isn't restored because another one has its place", async () => {
      const key = "2020-05-01 10:00";
      const at = (id: string, maxDepthMeters: number): StoredDive => ({
        ...dive(id, {}),
        sources: [
          { id: `${id}-import`, kind: "ssi", key, fields: { date: "2020-05-01", maxDepthMeters } },
        ],
      });
      const [deleted, other] = [at("deleted", 10), at("other", 20)];
      const backup = (...dives: StoredDive[]) =>
        writeBackup(
          dives.map((one) => ({
            ...one,
            sources: one.sources.map((source) => ({ ...source, files: { original: "H4sI" } })),
          })),
          [],
          [],
          new Date(),
        );
      answer.mockImplementation(async (address, init) =>
        init?.method === "POST" ? Response.json({ added: [] }) : usual(address, init),
      );
      // Its id is in the log, but only as a dive that this one is not.
      log = [{ ...other, fields: { differentFrom: [deleted.id] } }];
      open("/backup");
      await choose(backup(deleted, other));
      expect(
        await screen.findByText(/1 already here.* 1 not added.* the same: 1 May 2020\./),
      ).toBeTruthy();
      // Without the log it can't tell.
      const refusing = answer.getMockImplementation() as typeof usual;
      answer.mockImplementation(async (address, init) =>
        init?.method === "POST" ? refusing(address, init) : new Response("", { status: 500 }),
      );
      await choose(backup(deleted));
      expect(
        await screen.findByText(/^Added 0 dives. 1 not added, and your log can't/),
      ).toBeTruthy();
      answer.mockImplementation(refusing);
      // The same import, only under another dive.
      await choose(backup({ ...deleted, sources: other.sources }));
      expect(await screen.findByText(/^Added 0 dives. 1 already here[^.]*.$/)).toBeTruthy();
    });

    it("asks about a match that is in doubt, and doesn't count it as skipped", async () => {
      inLogBut([PIER, "Silfra"], { key: olderPier().key, fields: { maxDepthMeters: 5 } });
      open("/import");
      await choose(ssiFile);
      expect(await screen.findByText(/not enough agrees to tell/)).toBeTruthy();
      expect(await screen.findByText("1 dive to add, 1 to decide, 11 skipped.")).toBeTruthy();
      await press(/^Update anyway/);
      expect(screen.getByRole("button", { name: "Add 1 and update 1 dive" })).toBeTruthy();
    });

    it("asks again when what was to be added turns out to be an update", async () => {
      inLogBut([PIER], { key: "2009 ? 12 ?", fields: {} });
      open("/import");
      await choose(ssiFile);
      await press(/^Add anyway/);
      answer.mockImplementation(async (address, init) => {
        if (init?.method !== "POST") return usual(address, init);
        inLogBut([PIER], olderPier());
        return Response.json({ error: "Try later." }, { status: 500 });
      });
      await press(/^Add 1 dive/);
      expect(await screen.findByText(/This file has changes/)).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Update 1 dive/ })).toBeNull();
      await press(/^Update anyway/);
      expect(screen.getByRole("button", { name: "Update 1 dive" })).toBeTruthy();
    });

    it("doesn't take what it has just updated for another dive, while the rest is saved", async () => {
      inLogBut([PIER, "Silfra"], olderPier());
      open("/import");
      await choose(ssiFile);
      let isAdding = false;
      answer.mockImplementation((address, init) => {
        if (init?.method === "PUT") return Promise.resolve(new Response(null, { status: 204 }));
        if (init?.method !== "POST") return usual(address, init);
        isAdding = true;
        return new Promise(() => {});
      });
      await press(/^Add 1 and update 1 dive/);
      await waitFor(() => expect(isAdding).toBe(true));
      expect(await screen.findByText("Updated.")).toBeTruthy();
      expect(screen.queryByRole("button", { name: /anyway/ })).toBeNull();
    });
  });

  it("can put back what was left out while the log was loading", async () => {
    const { latitude: _, longitude: __, ...less } = suuntoSource().fields;
    inLog(less);
    let arrive = () => {};
    instead = () =>
      new Promise((done) => {
        arrive = () => done(Response.json(log));
      });
    const user = open("/import");
    await choose();
    await user.click(await screen.findByRole("button", { name: /^Leave out/ }));
    instead = undefined;
    arrive();
    await screen.findByText(/This file has changes/);
    await user.click(screen.getByRole("button", { name: /^Put back/ }));
    expect(screen.getByRole("button", { name: "Update 1 dive" })).toBeTruthy();
  });

  it("asks nothing about what was left out by hand while the log was loading", async () => {
    const { latitude: _, longitude: __, ...less } = suuntoSource().fields;
    inLog({ ...less, visibilityMeters: 20 });
    let arrive = () => {};
    instead = () =>
      new Promise((done) => {
        arrive = () => done(Response.json(log));
      });
    const user = open("/import");
    await choose();
    await user.click(await screen.findByRole("button", { name: /^Leave out/ }));
    instead = undefined;
    arrive();
    await screen.findByText(/lacks some of what is there now/);
    await user.click(screen.getByRole("button", { name: /^Put back/ }));
    expect(screen.getByRole("button", { name: "Update 1 dive" })).toBeTruthy();
  });
});

describe("a page that stays open", () => {
  const OWN = "0123456789abcdef";
  const NEWER = "fedcba9876543210";
  let latest: string | undefined;
  const opened = Date.now();
  const comeBack = (minutes: number) => {
    vi.spyOn(Date, "now").mockReturnValue(opened + minutes * 60_000);
    document.dispatchEvent(new Event("visibilitychange"));
  };
  const offer = () => screen.queryByRole("button", { name: "Reload" });
  const settle = () => new Promise((done) => setTimeout(done, 20));
  /** Whether the browser would ask before it closes or reloads the page. */
  const isAskedByBrowser = () => {
    const closing = new Event("beforeunload", { cancelable: true });
    window.dispatchEvent(closing);
    return closing.defaultPrevented;
  };

  beforeEach(() => {
    const meta = document.createElement("meta");
    meta.name = "version";
    meta.content = OWN;
    document.head.append(meta);
    latest = OWN;
    vi.stubGlobal("fetch", async (address: string, init?: RequestInit) => {
      if (address !== "/version.txt") return answer(address, init);
      if (!latest) throw new TypeError("offline");
      return new Response(latest);
    });
  });
  afterEach(() => document.querySelector('meta[name="version"]')?.remove());

  it("offers to reload once a newer version is online", async () => {
    open("/dives");
    await screen.findByText("Salt Pier");
    // The same version, no connection, and what a login in front could answer.
    for (const [index, said] of [OWN, undefined, "<h1>Log in</h1>"].entries()) {
      latest = said;
      comeBack(2 + index * 2);
      await settle();
      expect(offer()).toBeNull();
    }
    latest = NEWER;
    comeBack(10);
    await waitFor(() => expect(offer()).toBeTruthy());
    expect(screen.getByRole("status").textContent).toBe("There is a new version of Bottom Time.");
  });

  it("says so when it was old from the start, and not without a connection", async () => {
    latest = NEWER;
    const user = open("/dives");
    await waitFor(() => expect(offer()).toBeTruthy());
    window.dispatchEvent(new Event("offline"));
    await waitFor(() => expect(offer()).toBeNull());
    comeBack(2);
    await waitFor(() => expect(offer()).toBeTruthy());
    // The connection is gone, but the browser hasn't noticed. Reloading would lose the page.
    latest = undefined;
    await user.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("Can't get the new version right now."),
    );
    // The old version is back online, so there is nothing to reload for.
    latest = OWN;
    await user.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(offer()).toBeNull());
    expect(document.activeElement?.tagName).toBe("H1");
  });

  it("asks again as soon as the connection is back", async () => {
    open("/dives");
    await screen.findByText("Salt Pier");
    await settle();
    latest = NEWER;
    window.dispatchEvent(new Event("online"));
    await waitFor(() => expect(offer()).toBeTruthy());
  });

  it("no longer says that it can't be had once it can", async () => {
    latest = NEWER;
    const user = open("/dives");
    await waitFor(() => expect(offer()).toBeTruthy());
    latest = undefined;
    await user.click(screen.getByRole("button", { name: "Reload" }));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/^Can't get/));
    latest = NEWER;
    comeBack(2);
    await waitFor(() =>
      expect(screen.getByRole("status").textContent).toBe("There is a new version of Bottom Time."),
    );
  });

  it("stays when an older question fails after a newer one was answered", async () => {
    const usual = globalThis.fetch;
    let fail = () => {};
    globalThis.fetch = ((address: string, init?: RequestInit) => {
      if (address !== "/version.txt") return usual(address, init);
      globalThis.fetch = usual;
      return new Promise((_, reject) => {
        fail = () => reject(new TypeError("The connection is gone."));
      });
    }) as typeof fetch;
    open("/dives");
    await screen.findByText("Salt Pier");
    latest = NEWER;
    window.dispatchEvent(new Event("online"));
    await waitFor(() => expect(offer()).toBeTruthy());
    fail();
    await settle();
    expect(offer()).toBeTruthy();
  });

  it("can't drop the files chosen for an import without a question", async () => {
    const user = open("/import");
    await screen.findByRole("heading", { level: 1 });
    expect(isAskedByBrowser()).toBe(false);
    const chooser = document.querySelector<HTMLInputElement>("input[type=file]");
    await user.upload(chooser as HTMLInputElement, new File([suuntoFile], "dive.json"));
    await waitFor(() => expect(isAskedByBrowser()).toBe(true));
    // Its own link leaves nothing. Another one asks.
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(screen.getByRole("link", { name: "Import" }));
    expect(confirm).not.toHaveBeenCalled();
    expect(isAskedByBrowser()).toBe(true);
    await user.click(screen.getByRole("link", { name: "Dives" }));
    expect(confirm).toHaveBeenCalledWith("Leave without importing what you chose?");
    expect(window.location.pathname).toBe("/import");
  });

  it("asks once before Reload drops what isn't saved", async () => {
    latest = NEWER;
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = open("/dives/new");
    await user.type(await screen.findByLabelText("Notes"), "Calm");
    await user.click(await screen.findByRole("button", { name: "Reload" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledWith("Leave without saving this dive?"));
    expect(isAskedByBrowser()).toBe(true);
    // This stand-in for a browser can't reload, and only says so.
    vi.spyOn(console, "error").mockImplementation(() => {});
    confirm.mockReturnValue(true);
    await user.click(await screen.findByRole("button", { name: "Reload" }));
    await waitFor(() => expect(confirm).toHaveBeenCalledTimes(2));
    expect(isAskedByBrowser()).toBe(false);
  });

  it("leaves the foot of the screen to a login that has run out", async () => {
    latest = NEWER;
    instead = () => Response.json({ error: "Log in." }, { status: 401 });
    open("/dives");
    expect(await screen.findByRole("link", { name: "Log in again" })).toBeTruthy();
    await settle();
    expect(offer()).toBeNull();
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
    answer.mockImplementationOnce(async () => Response.json(places));
    answer.mockImplementationOnce(async () => Response.json(photos));
    answer.mockImplementationOnce(async () => Response.json(training));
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

describe("the dives around one", () => {
  const trip = { place: "Bonaire", country: "Caribbean Netherlands" };
  beforeEach(() => {
    log = [
      dive("one", { ...trip, siteName: "Salt Pier", date: "2024-03-04" }),
      dive("two", { ...trip, siteName: "Karpata", date: "2024-03-05", notes: "Windy" }),
      dive("said", { ...trip, siteName: "Oil Slick", date: "2024-03-05", purpose: "fun" }),
      dive("late", { ...trip, siteName: "Something Special", date: "2024-03-20" }),
    ];
  });
  const markAsTraining = async () => {
    const user = open("/dives/one/edit");
    await screen.findByDisplayValue("Salt Pier");
    await user.selectOptions(screen.getByLabelText("Training or fun"), "training");
    await user.type(await screen.findByLabelText("Course"), "Rescue Diver");
    await user.click(saveAt("top"));
    await screen.findByText("The same for the dives around it?");
    return user;
  };

  it("get what was entered for it, once that is confirmed", async () => {
    const user = await markAsTraining();
    expect(sent("PUT")).toHaveLength(1);
    expect(screen.getByRole("checkbox", { name: "Training: Rescue Diver" })).toBeTruthy();
    expect(screen.queryByRole("checkbox", { name: /Oil Slick|Something Special/ })).toBeNull();
    let release = () => {};
    hold = new Promise((done) => {
      release = done;
    });
    await user.click(screen.getByRole("button", { name: "Fill in 1 dive" }));
    for (const box of screen.getAllByRole<HTMLInputElement>("checkbox")) {
      expect(box.disabled).toBe(true);
    }
    release();
    expect((await screen.findByText("Filled in 1 dive.")) === document.activeElement).toBe(true);
    expect(log[1]?.fields).toEqual({
      ...trip,
      siteName: "Karpata",
      date: "2024-03-05",
      notes: "Windy",
      purpose: "training",
      course: "Rescue Diver",
    });
    expect(sent("PUT")).toHaveLength(2);
    expect(window.location.search).toBe("");
  });

  it("stay as they are otherwise", async () => {
    const user = await markAsTraining();
    await user.click(screen.getByRole("checkbox", { name: /Karpata/ }));
    await user.click(screen.getByRole("button", { name: "Fill in" }));
    await user.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText("The same for the dives around it?")).toBeNull();
    expect(document.activeElement?.textContent).toBe("Salt Pier");
    expect(sent("PUT")).toHaveLength(1);
  });

  it("aren't asked about when nothing was entered that they lack", async () => {
    const user = open("/dives/one/edit");
    await screen.findByDisplayValue("Salt Pier");
    await user.type(screen.getByLabelText("Notes"), "Calm");
    await user.click(saveAt("top"));
    await waitFor(() => expect(window.location.pathname).toBe("/dives/one"));
    expect(window.location.search).toBe("");
    expect(screen.queryByText("The same for the dives around it?")).toBeNull();
  });

  it("can be filled in later, leaving out a field", async () => {
    log[0] = dive("one", { ...log[0]?.fields, weightKilograms: 6, waterType: "salt" });
    const user = open("/dives/one");
    await user.click(await screen.findByRole("link", { name: "Fill in the dives around it" }));
    // Weight changes from day to day, so that is for the diver to say.
    const box = await screen.findByRole<HTMLInputElement>("checkbox", { name: "Weight: 6 kg" });
    expect(box.checked).toBe(false);
    await user.click(box);
    await user.click(screen.getByLabelText("Weight: 6 kg, 2 of 2 dives"));
    const oilSlick = screen.getAllByRole("checkbox", { name: /Oil Slick/ });
    await user.click(oilSlick.at(-1) as HTMLElement);
    expect(box.indeterminate).toBe(true);
    await user.click(screen.getByRole("checkbox", { name: "Water: Salt" }));
    await user.click(screen.getByRole("button", { name: "Fill in 1 dive" }));
    await screen.findByText("Filled in 1 dive.");
    expect(log[1]?.fields.weightKilograms).toBe(6);
    expect(log[1]?.fields.waterType).toBeUndefined();
  });

  it("says why nothing was saved when it was filled in somewhere else meanwhile", async () => {
    const user = await markAsTraining();
    log[1] = {
      ...dive("two", { ...log[1]?.fields, purpose: "training", course: "X" }),
      version: 2,
    };
    await user.click(screen.getByRole("button", { name: "Fill in 1 dive" }));
    expect(await screen.findByText(/^Karpata, .* changed somewhere else/)).toBeTruthy();
    expect(screen.queryByRole("checkbox")).toBeNull();
  });

  it("names one that was deleted somewhere else", async () => {
    const user = await markAsTraining();
    log.splice(1, 1);
    await user.click(screen.getByRole("button", { name: "Fill in 1 dive" }));
    expect(await screen.findByText(/^Karpata, .* deleted somewhere else\.$/)).toBeTruthy();
    // Nothing is left to ask about.
    const close = await screen.findByRole("button", { name: "Close" });
    expect(document.activeElement).toBe(close);
    expect(screen.queryByText("The same for the dives around it?")).toBeNull();
    await user.click(close);
    expect(screen.queryByText(/deleted somewhere else/)).toBeNull();
  });

  it("can be filled in after one of them was deleted somewhere else", async () => {
    log[2] = dive("said", { ...trip, siteName: "Oil Slick", date: "2024-03-05" });
    const user = await markAsTraining();
    log.splice(1, 1);
    await user.click(screen.getByRole("button", { name: "Fill in 2 dives" }));
    expect(await screen.findByText(/^Karpata, .* Try again for the rest\.$/)).toBeTruthy();
    await user.click(await screen.findByRole("button", { name: "Fill in 1 dive" }));
    expect(await screen.findByText("Filled in 1 dive.")).toBeTruthy();
  });

  it("counts one whose answer was lost as filled in once it is tried again", async () => {
    const user = await markAsTraining();
    const usual = answer.getMockImplementation() as NonNullable<
      ReturnType<typeof answer.getMockImplementation>
    >;
    answer.mockImplementation(async (address, init) => {
      const response = await usual(address, init);
      if (init?.method === "PUT") throw new TypeError("The connection is gone.");
      return response;
    });
    await user.click(screen.getByRole("button", { name: "Fill in 1 dive" }));
    await screen.findByText(/Can't reach the log/);
    answer.mockImplementation(usual);
    await user.click(screen.getByRole("button", { name: "Fill in 1 dive" }));
    expect(await screen.findByText("Filled in 1 dive.")).toBeTruthy();
    expect(log[1]).toMatchObject({ version: 2, fields: { purpose: "training" } });
  });

  it("are left alone once the page is left halfway, which it asks about", async () => {
    log[2] = dive("said", { ...trip, siteName: "Oil Slick", date: "2024-03-05" });
    const user = await markAsTraining();
    let release = () => {};
    hold = new Promise((done) => {
      release = done;
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(screen.getByRole("button", { name: "Fill in 2 dives" }));
    await user.click(screen.getByRole("link", { name: "Dives" }));
    expect(confirm).toHaveBeenCalledWith(expect.stringMatching(/being filled in/));
    expect(window.location.pathname).toBe("/dives/one");
    confirm.mockReturnValue(true);
    await user.click(screen.getByRole("link", { name: "Dives" }));
    release();
    await screen.findByText("4 dives");
    await waitFor(() => expect(log[1]?.fields.purpose).toBe("training"));
    await new Promise((done) => setTimeout(done, 20));
    expect(log[2]?.fields.purpose).toBeUndefined();
  });

  it("don't stop the next page from asking about what it has unsaved", async () => {
    const user = await markAsTraining();
    let release = () => {};
    hold = new Promise((done) => {
      release = done;
    });
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    await user.click(screen.getByRole("button", { name: "Fill in 1 dive" }));
    await user.click(screen.getByRole("link", { name: "Add dive" }));
    await user.type(await screen.findByLabelText("Notes"), "Calm");
    release();
    await waitFor(() => expect(log[1]?.fields.purpose).toBe("training"));
    await new Promise((done) => setTimeout(done, 20));
    confirm.mockClear();
    await user.click(screen.getByRole("link", { name: "Dives" }));
    expect(confirm).toHaveBeenCalledWith("Leave without saving this dive?");
  });

  it("says how far it came when the log can't be reached halfway", async () => {
    log[2] = dive("said", { ...trip, siteName: "Oil Slick", date: "2024-03-05" });
    const user = await markAsTraining();
    const fails = [false, true];
    const usual = answer.getMockImplementation();
    answer.mockImplementation(async (address, init) =>
      init?.method === "PUT" && fails.shift()
        ? Response.json({ error: "Out of order." }, { status: 500 })
        : (usual as NonNullable<typeof usual>)(address, init),
    );
    await user.click(screen.getByRole("button", { name: "Fill in 2 dives" }));
    const alert = await screen.findByText(/Filled in 1 of 2 dives/);
    answer.mockImplementation(usual as NonNullable<typeof usual>);
    expect(alert.textContent).toContain("Out of order.");
    await user.click(screen.getByRole("button", { name: "Fill in 1 dive" }));
    await screen.findByText("Filled in 2 dives.");
    expect(log.filter(({ fields }) => fields.purpose === "training")).toHaveLength(3);
  });
});

describe("the code for SSI", () => {
  const fields = { siteName: "Salt Pier", place: "Bonaire" };
  const told = {
    ...fields,
    date: "2024-03-04",
    entryTime: "09:10",
    durationSeconds: 2700,
    maxDepthMeters: 18,
  };
  beforeEach(() => {
    const source = { id: "ssi-1", kind: "ssi", key: "1", fields: told } as const;
    log = [{ id: "pier", version: 1, fields: {}, sources: [source] }];
  });

  it("has SSI's number for the site, and says so", async () => {
    vi.spyOn(packing, "unpack").mockResolvedValue(
      JSON.stringify({ dive: { odin_user_log_dive_sites_id: 3314 } }),
    );
    let release = () => {};
    const usual = answer.getMockImplementation() as NonNullable<
      ReturnType<typeof answer.getMockImplementation>
    >;
    const sources = new Promise<void>((done) => {
      release = done;
    });
    answer.mockImplementation(async (address, init) => {
      if (address.includes("/sources/")) await sources;
      return usual(address, init);
    });
    open("/dives/pier/code");
    await screen.findByText(/45 min/);
    // It must not change while someone is scanning it.
    expect(screen.queryByRole("img", { name: /QR code/ })).toBeNull();
    expect(screen.getByText("Looking up the dive site…")).toBeTruthy();
    release();
    const drawn = (await screen.findByRole("img", { name: /QR code/ })).querySelector("path");
    const { data } = encode(
      "dive;noid;dive_type:0;divetime:45;datetime:202403040910;depth_m:18.0;user_firstname:;user_lastname:;site:3314",
      { ecc: "M", border: 4 },
    );
    const squares = data.flatMap((row, y) =>
      row.flatMap((dark, x) => (dark ? `M${x} ${y}h1v1h-1z` : [])),
    );
    expect(drawn?.getAttribute("d")).toBe(squares.join(""));
    expect(screen.getByText(/SSI's number for the dive site/)).toBeTruthy();
    answer.mockImplementation(usual);
  });

  it("comes without the site if that can't be looked up", async () => {
    vi.spyOn(packing, "unpack").mockRejectedValue(new Error("Damaged"));
    open("/dives/pier/code");
    expect(await screen.findByRole("img", { name: /QR code/ })).toBeTruthy();
    expect(screen.getByText(/couldn't be looked up/)).toBeTruthy();
  });
});

describe("places with names of the diver's own", () => {
  const at = (longitude: number, latitude: number) => ({ longitude, latitude });
  const fields = {
    gozo: { place: "Għawdex", country: "Malta", date: "2020-05-01", ...at(14.25, 36.05) },
    comino: { place: "Comino", country: "Malta", date: "2021-06-01", ...at(14.33, 36.01) },
    silfra: { place: "Silfra", country: "Iceland", date: "2022-01-01", ...at(-21, 64) },
  };
  beforeEach(() => {
    // Not in jsdom.
    Element.prototype.checkVisibility = () => true;
    log = Object.entries(fields).map(([id, one]) => dive(id, one));
  });
  const rows = () =>
    screen
      .getAllByRole("listitem")
      .map((row) => /^\D+/.exec(row.textContent ?? "")?.[0])
      .filter(Boolean);

  const combine = async () => {
    const user = open("/");
    await user.click(await screen.findByRole("button", { name: /^Għawdex/ }));
    await user.click(screen.getByRole("button", { name: "Rename or combine" }));
    const name = screen.getByLabelText("Name");
    await user.clear(name);
    await user.type(name, "Gozo");
    await user.click(screen.getByRole("checkbox", { name: /^Comino.*km away/ }));
    await user.click(screen.getByRole("button", { name: "Save place" }));
    await screen.findByRole("heading", { name: "Gozo" });
    return user;
  };

  it("combines two under one name, and puts them back, without touching a dive", async () => {
    const before = JSON.stringify(log);
    const user = await combine();
    // On the map and beside it.
    await user.click(screen.getAllByRole("button", { name: "All places" })[0] as HTMLElement);
    expect(rows()).toEqual(["Silfra", "Gozo"]);
    expect(JSON.stringify(log)).toBe(before);
    expect(calls.filter((call) => !call.startsWith("GET"))).toEqual(["PUT /api/places"]);

    await user.click(screen.getByRole("link", { name: "Dives" }));
    await user.click(await screen.findByRole("button", { name: "Gozo" }));
    expect(screen.getByRole("heading", { name: "2 dives" })).toBeTruthy();

    await user.click(screen.getByRole("link", { name: "Globe" }));
    await user.click(await screen.findByRole("button", { name: /^Gozo/ }));
    await user.click(screen.getByRole("button", { name: "Rename or combine" }));
    await user.click(screen.getByRole("button", { name: "Show as recorded" }));
    await screen.findByRole("button", { name: /^Comino/ });
    expect(places.groups).toEqual([]);
  });

  it("doesn't make two places of one name, or one of nothing", async () => {
    const user = open("/");
    await user.click(await screen.findByRole("button", { name: /^Għawdex/ }));
    await user.click(screen.getByRole("button", { name: "Rename or combine" }));
    const name = screen.getByLabelText("Name");
    await user.clear(name);
    await user.click(screen.getByRole("button", { name: "Save place" }));
    expect(screen.getByRole("alert").textContent).toBe("Give it a name.");
    await user.type(name, "comino");
    await user.click(screen.getByRole("button", { name: "Save place" }));
    expect(screen.getByRole("alert").textContent).toContain("Comino isn't ticked");
    await user.clear(name);
    await user.type(name, "Gozo");
    await user.click(screen.getByRole("checkbox", { name: /^Għawdex/ }));
    await user.click(screen.getByRole("button", { name: "Save place" }));
    expect(screen.getByRole("alert").textContent).toBe("Tick at least one place.");
    expect(sent("PUT")).toEqual([]);
  });

  it("keeps what was typed when saving fails", async () => {
    const user = open("/");
    await user.click(await screen.findByRole("button", { name: /^Għawdex/ }));
    await user.click(screen.getByRole("button", { name: "Rename or combine" }));
    await user.type(screen.getByLabelText("Name"), "!");
    answer.mockImplementationOnce(() => Promise.reject(new TypeError("offline")));
    await user.click(screen.getByRole("button", { name: "Save place" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Can't reach the log");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Name").value).toBe("Għawdex!");
  });

  it("asks before what was typed is lost, but not when it is cancelled", async () => {
    const user = open("/");
    await user.click(await screen.findByRole("button", { name: /^Għawdex/ }));
    await user.click(screen.getByRole("button", { name: "Rename or combine" }));
    await user.type(screen.getByLabelText("Name"), "!");
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    await user.click(screen.getByRole("link", { name: "Dives" }));
    expect(confirm).toHaveBeenCalledWith("Leave without saving this place?");
    expect(screen.getByLabelText<HTMLTextAreaElement>("Name").value).toBe("Għawdex!");
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    await user.click(screen.getByRole("link", { name: "Dives" }));
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("heading", { name: "3 dives" })).toBeTruthy();
  });

  it("keeps what was typed when the place was named somewhere else meanwhile", async () => {
    const user = open("/");
    await user.click(await screen.findByRole("button", { name: /^Għawdex/ }));
    await user.click(screen.getByRole("button", { name: "Rename or combine" }));
    await user.type(screen.getByLabelText("Name"), "!");
    const nobody = { places: [], dives: [] };
    const recorded = ["Għawdex", "Comino"].map((name) => ({ name, country: "Malta" }));
    const group = { ...nobody, id: "other", name: "Gozo", places: recorded, apart: nobody };
    places = { version: 1, groups: [group] };
    await user.click(screen.getByRole("button", { name: "Save place" }));
    expect((await screen.findByRole("alert")).textContent).toContain("changed somewhere else");
    // Loaded again since.
    await screen.findByRole("button", { name: "Show as recorded" });
    expect(screen.getByLabelText<HTMLTextAreaElement>("Name").value).toBe("Għawdex!");
    expect(screen.getByRole("alert")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save place" }));
    await screen.findByRole("heading", { name: "Għawdex!" });
    expect(places.groups).toMatchObject([
      { id: "other", name: "Għawdex!", places: expect.arrayContaining(recorded) },
    ]);
  });

  it("doesn't close a dive form that was opened while it was saving", async () => {
    const user = open("/");
    await user.click(await screen.findByRole("button", { name: /^Għawdex/ }));
    await user.click(screen.getByRole("button", { name: "Rename or combine" }));
    await user.type(screen.getByLabelText("Name"), "!");
    let release = () => {};
    hold = new Promise((done) => {
      release = done;
    });
    await user.click(screen.getByRole("button", { name: "Save place" }));
    vi.stubGlobal("confirm", () => true);
    await user.click(screen.getByRole("link", { name: "Add dive" }));
    await user.type(await screen.findByLabelText("Dive site"), "Karpata");
    release();
    await waitFor(() => expect(places.groups).toHaveLength(1));
    // Long enough for the answer to arrive.
    await new Promise((done) => setTimeout(done, 50));
    expect(window.location.pathname).toBe("/dives/new");
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    await user.click(screen.getByRole("link", { name: "Dives" }));
    expect(confirm).toHaveBeenCalledWith("Leave without saving this dive?");
  });

  it("stays open when another device took the name away, and doesn't undo a new one", async () => {
    const user = await combine();
    await user.click(screen.getByRole("button", { name: "Rename or combine" }));
    await user.click(screen.getByRole("checkbox", { name: /^Silfra/ }));
    places = {
      version: 5,
      groups: places.groups.map((group) => ({ ...group, name: "Elsewhere" })),
    };
    await user.click(screen.getByRole("button", { name: "Save place" }));
    await screen.findByDisplayValue("Elsewhere");
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /^Silfra/ }).checked).toBe(true);
    await user.type(screen.getByLabelText("Name"), "!");
    places = { version: 9, groups: [] };
    await user.click(screen.getByRole("button", { name: "Save place" }));
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Show as recorded" })).toBeNull(),
    );
    expect(screen.getByLabelText<HTMLTextAreaElement>("Name").value).toBe("Elsewhere!");
    for (const name of [/^Għawdex/, /^Comino/, /^Silfra/]) {
      expect(screen.getByRole<HTMLInputElement>("checkbox", { name }).checked).toBe(true);
    }
    expect(screen.getByRole("alert").textContent).toContain("changed somewhere else");
  });

  it("keeps the tick on a place whose name another device took away", async () => {
    const user = await combine();
    // On the map and beside it.
    await user.click(screen.getAllByRole("button", { name: "All places" })[0] as HTMLElement);
    await user.click(await screen.findByRole("button", { name: /^Silfra/ }));
    await user.click(screen.getByRole("button", { name: "Rename or combine" }));
    await user.click(screen.getByRole("checkbox", { name: /^Gozo/ }));
    places = { version: 5, groups: [] };
    await user.click(screen.getByRole("button", { name: "Save place" }));
    const parts = [
      await screen.findByRole<HTMLInputElement>("checkbox", { name: /^Għawdex/ }),
      screen.getByRole<HTMLInputElement>("checkbox", { name: /^Comino/ }),
    ];
    expect(parts.map(({ checked }) => checked)).toEqual([true, true]);
  });

  it("suggests a new dive close by for it, on its own page and on the globe page", async () => {
    await combine();
    cleanup();
    log.push(dive("fresh", { place: "Xlendi", date: "2024-01-01", ...at(14.21, 36.03) }));
    open("/dives/silfra");
    await screen.findByRole("heading", { name: "Site not recorded" });
    expect(screen.queryByRole("button", { name: "Keep apart" })).toBeNull();
    cleanup();
    const user = open("/dives/fresh");
    await user.click(await screen.findByRole("button", { name: "Add to Gozo" }));
    await screen.findByText("Added to Gozo.");
    cleanup();
    open("/");
    await screen.findByRole("button", { name: /^Gozo3 dives/ });
    expect(screen.queryByRole("button", { name: "Keep apart" })).toBeNull();
  });

  it("remembers a no", async () => {
    await combine();
    cleanup();
    log.push(dive("fresh", { place: "Xlendi", date: "2024-01-01", ...at(14.21, 36.03) }));
    const user = open("/");
    await user.click(await screen.findByRole("button", { name: "Keep apart" }));
    await screen.findByText("Kept apart from Gozo.");
    cleanup();
    open("/");
    await screen.findByRole("button", { name: /^Xlendi/ });
    expect(screen.queryByRole("button", { name: "Keep apart" })).toBeNull();
  });

  it("are put back from a backup, and say so when that fails", async () => {
    const recorded = [{ name: "Għawdex", country: "Malta" }];
    const nobody = { places: [], dives: [] };
    const group = { ...nobody, id: "group", name: "Gozo", places: recorded, apart: nobody };
    const file = new File([writeBackup([], [group], [], new Date())], "backup.json");
    open("/backup");
    const choose = () => {
      const input = document.querySelector<HTMLInputElement>('input[type="file"]');
      fireEvent.change(input as HTMLInputElement, { target: { files: [file] } });
    };
    await waitFor(() => expect(calls).toContain("GET /api/places"));
    answer.mockImplementationOnce(async () => new Response("", { status: 500 }));
    choose();
    expect(await screen.findByText(/names for places weren't put back/)).toBeTruthy();
    expect(places.groups).toEqual([]);
    choose();
    expect(await screen.findByText(/Put back your names for places/)).toBeTruthy();
    expect(places.groups).toEqual([group]);
  });
});

describe("photos of a dive", () => {
  const photo = (id: string, takenAt?: string, of = "reef") => ({
    id,
    dive: of,
    width: 2048,
    height: 1365,
    ...(takenAt && { takenAt }),
  });
  const grid = () => screen.queryAllByRole("button", { name: /^\d of \d/ });
  const file = (name: string) => new File([name], name, { type: "image/jpeg" });

  beforeEach(() => {
    HTMLDialogElement.prototype.showModal = function () {
      this.open = true;
    };
    HTMLDialogElement.prototype.close = function () {
      this.open = false;
      this.dispatchEvent(new Event("close"));
    };
    // The stand-in for a browser can't draw.
    const small = new Blob([jpeg]);
    vi.spyOn(pictures, "prepare").mockImplementation(async (from) => {
      const { name } = from as File;
      if (name.endsWith(".txt")) return undefined;
      const { dive: _, ...made } = photo(name.replace(".jpg", ""), "2026-05-01T10:12:30");
      return { photo: made, small, large: small };
    });
    vi.spyOn(pictures, "prepareAgain").mockImplementation(async (large, known) => ({
      photo: { ...known, width: 2048, height: 1365 },
      small,
      large,
    }));
  });

  it("can be in an album elsewhere, also without storage for photos", async () => {
    photos.isOn = false;
    const user = open("/dives/reef/edit");
    await user.click(await screen.findByText("More details"));
    await user.type(screen.getByLabelText("Photo album"), "photos.example/album");
    await user.click(screen.getAllByRole("button", { name: "Save dive" })[0] as HTMLElement);
    const link = await screen.findByRole("link", { name: "Open the album in a new tab" });
    expect(link.getAttribute("href")).toBe("https://photos.example/album");
    expect(link.getAttribute("rel")).toBe("noreferrer");
    expect(screen.queryByRole("button", { name: "Add photos" })).toBeNull();
  });

  it("can be linked to from the dive itself", async () => {
    const user = open("/dives/reef");
    await user.click(await screen.findByRole("link", { name: "Add an album link" }));
    const field = await screen.findByLabelText("Photo album");
    expect(document.activeElement).toBe(field);
    expect(field.closest("details")?.open).toBe(true);
    await user.keyboard("photos.example/a{Enter}");
    await screen.findByRole("link", { name: "Open the album in a new tab" });
    expect(screen.queryByRole("link", { name: "Add an album link" })).toBeNull();
  });

  it("in an album are something recorded, even if nothing else is", async () => {
    photos.isOn = false;
    log = [
      { id: "bare", version: 1, fields: { albumLink: "https://photos.example/a" }, sources: [] },
    ];
    open("/dives/bare");
    await screen.findByRole("link", { name: "Open the album in a new tab" });
    expect(screen.queryByText(/^Nothing else recorded/)).toBeNull();
  });

  it("are added, and what can't be is named", async () => {
    photos.photos = [photo("old")];
    const user = open("/dives/reef");
    const input = await screen.findByLabelText("Photos to add");
    await user.upload(input, [file("one.jpg"), file("old.jpg"), file("one.jpg")]);
    expect(
      await screen.findByText("Added 1 photo. In your log already: old.jpg, one.jpg."),
    ).toBeTruthy();
    expect(photos.photos.map(({ id, dive }) => [id, dive])).toEqual([
      ["old", "reef"],
      ["one", "reef"],
    ]);
    expect(grid().map(({ firstChild }) => (firstChild as HTMLImageElement).alt)).toEqual([
      "1 of 2: 1 May 2026, 10:12",
      "2 of 2: no time recorded",
    ]);
    fireEvent.change(input, { target: { files: [new File([""], "notes.txt")] } });
    expect(await screen.findByText("Can't be opened as a photo: notes.txt.")).toBeTruthy();
  });

  it("stop at the first one that is refused, and say why", async () => {
    const user = open("/dives/reef");
    const input = await screen.findByLabelText("Photos to add");
    instead = () => Response.json({ error: "There is no room." }, { status: 507 });
    await user.upload(input, [file("one.jpg"), file("two.jpg")]);
    expect(
      await screen.findByText(/^Stopped at .*. There is no room. Choose it and the rest again.$/),
    ).toBeTruthy();
    expect(sent("PUT")).toEqual(["PUT /api/photos/one"]);
    expect(grid()).toHaveLength(0);
  });

  it("are shown one at a time, and deleted only after asking", async () => {
    photos.photos = [photo("b", "2026-05-01T11:00:00"), photo("a", "2026-05-01T10:00:00")];
    const user = open("/dives/reef");
    await screen.findByLabelText("Photos to add");
    await user.click(grid()[0] as HTMLElement);
    expect(screen.getByText("1 of 2 · 1 May 2026, 10:00")).toBeTruthy();
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "ArrowRight" });
    expect(screen.getByText("2 of 2 · 1 May 2026, 11:00")).toBeTruthy();

    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(photos.photos).toHaveLength(2);
    confirm.mockReturnValue(true);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(await screen.findByText("1 of 1 · 1 May 2026, 10:00")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(photos.photos).toEqual([]);
    // The picture that had the focus is gone.
    expect(document.activeElement?.textContent).toBe("Add photos");
  });

  it("are on the depth chart when they were taken during the dive", async () => {
    keepsReadings();
    const source = { id: "import", ...suuntoSource() };
    log = [{ ...dive("reef", {}), sources: [source] }];
    const { date, entryTime } = source.fields;
    const minutesIn = (minutes: number) =>
      new Date(Date.parse(`${date}T${entryTime}:00Z`) + minutes * 60_000)
        .toISOString()
        .slice(0, 19);
    photos.photos = [
      photo("a", minutesIn(10)),
      photo("b", minutesIn(20)),
      photo("boat", minutesIn(-30)),
    ];
    const user = open("/dives/reef");
    const slider = await screen.findByRole("slider");
    const near = () => screen.getByRole("button", { name: /^Open the photo taken/ });
    expect(document.querySelectorAll(".profile-photo")).toHaveLength(2);
    fireEvent.change(slider, { target: { value: "0" } });
    expect(near().firstElementChild?.getAttribute("src")).toContain("/a/");
    fireEvent.change(slider, { target: { value: "1300" } });
    expect(near().firstElementChild?.getAttribute("src")).toContain("/b/");

    // Large, it says how deep that was, and going to another moves the chart along.
    await user.click(near());
    const dialog = screen.getByRole("dialog");
    expect(within(dialog).getByRole("status").textContent).toMatch(/^3 of 3 · .* · [\d.]+ m$/);
    fireEvent.keyDown(dialog, { key: "ArrowLeft" });
    expect(near().firstElementChild?.getAttribute("src")).toContain("/a/");
    const there = Number((slider as HTMLInputElement).value);
    expect(Math.abs(there - 600)).toBeLessThan(60);
    fireEvent.keyDown(dialog, { key: "ArrowLeft" });
    expect(within(dialog).getByRole("status").textContent).toMatch(/^1 of 3 · .*\d\d:\d\d$/);
    expect(Number((slider as HTMLInputElement).value)).toBe(there);
  });

  it("can be tagged with an animal of the dive, and with one that then is on the dive too", async () => {
    log = [dive("reef", { siteName: "Salt Pier", wildlife: [{ name: "Seahorse" }] })];
    photos.photos = [photo("a")];
    const user = open("/dives/reef");
    await user.click((await screen.findAllByRole("button", { name: /^1 of 1/ }))[0] as HTMLElement);
    await user.click(screen.getByRole("button", { name: "Tag animals" }));
    const box = screen.getByRole<HTMLInputElement>("checkbox", { name: "Seahorse" });
    expect(box.checked).toBe(false);
    expect(document.activeElement).toBe(box);
    await user.click(box);
    await user.type(screen.getByLabelText("Another animal"), "Green turtle");
    refusedPhotos.set("a", 500);
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe("No.");
    // The dive has it by now, and trying again doesn't add it twice.
    refusedPhotos.clear();
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(
      await screen.findByText("1 of 1 · no time recorded · Seahorse, Green turtle"),
    ).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Tag animals");
    expect(photos.photos[0]?.animals).toEqual(["Seahorse", "Green turtle"]);
    expect(log[0]?.fields.wildlife).toEqual([{ name: "Seahorse" }, { name: "Green turtle" }]);
  });

  it("keep the form open while their animals are being saved, to say what went wrong", async () => {
    log = [
      dive("reef", { siteName: "Salt Pier" }),
      dive("wall", { wildlife: [{ name: "Seahorse" }] }),
    ];
    photos.photos = [photo("a")];
    const user = open("/dives/reef");
    await user.click((await screen.findAllByRole("button", { name: /^1 of 1/ }))[0] as HTMLElement);
    await user.click(screen.getByRole("button", { name: "Tag animals" }));
    const field = screen.getByLabelText<HTMLInputElement>("Animal");
    await user.type(field, "sea");
    await user.click(screen.getByRole("button", { name: "Seahorse" }));
    expect(field.value).toBe("Seahorse");
    expect(document.activeElement).toBe(field);

    refusedPhotos.set("a", 500);
    let answerNow = () => {};
    hold = new Promise((done) => {
      answerNow = done;
    });
    await user.click(screen.getByRole("button", { name: "Save" }));
    const pressEscape = () => fireEvent(screen.getByRole("dialog"), new Event("cancel"));
    pressEscape();
    expect(screen.getByRole("button", { name: "Save" })).toBeTruthy();
    answerNow();
    expect((await screen.findByRole("alert")).textContent).toBe("No.");
    pressEscape();
    expect(screen.queryByRole("button", { name: "Save" })).toBeNull();
  });

  it("stand for an animal in place of the reference photo, until they are no longer tagged", async () => {
    const url = "https://inaturalist-open-data.s3.amazonaws.com/photos/1/medium.jpg";
    const species = {
      taxonId: 1,
      latin: "Hippocampus",
      photo: { url, by: "Ana", licence: "CC BY" as const },
    };
    log = [dive("reef", { siteName: "Salt Pier", wildlife: [{ name: "Seahorse", species }] })];
    photos.photos = [{ ...photo("a"), animals: ["seahorse"] }];
    const user = open("/wildlife");
    const link = await screen.findByRole("link", { name: /Seahorse/ });
    expect(link.querySelector("img")?.getAttribute("src")).toBe("/api/photos/a/small");
    expect(screen.queryByText(/reference photo/i)).toBeNull();
    await user.click(link);
    expect(screen.queryByText(/reference photo/i)).toBeNull();
    await user.click(grid()[0] as HTMLElement);
    await user.click(screen.getByRole("button", { name: "Tag animals" }));
    await user.click(screen.getByRole("checkbox", { name: "Seahorse" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/^Reference photo, not from your dive/)).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement?.textContent).toBe("Seahorse");
    expect(photos.photos).toEqual([photo("a")]);
  });

  it("can be the favourite of an animal, which then comes first until that is taken back", async () => {
    log = [dive("reef", { siteName: "Salt Pier", wildlife: [{ name: "Seahorse" }] })];
    const animals = ["Seahorse"];
    photos.photos = [
      { ...photo("a", "2026-05-01T10:00:00"), animals },
      { ...photo("b", "2026-05-01T11:00:00"), animals },
    ];
    const user = open("/wildlife?animal=seahorse");
    const first = () => grid()[0]?.querySelector("img")?.getAttribute("src");
    await screen.findByText(/^Is another one better/);
    expect(first()).toBe("/api/photos/a/large");
    await user.click(grid()[1] as HTMLElement);
    refusedPhotos.set("b", 500);
    await user.click(screen.getByRole("button", { name: "Make favourite" }));
    expect(await screen.findByText("No.")).toBeTruthy();
    refusedPhotos.clear();
    await user.click(screen.getByRole("button", { name: "Make favourite" }));
    expect(
      await screen.findByText("1 of 2 · 1 May 2026, 11:00 · Seahorse · favourite"),
    ).toBeTruthy();
    expect(first()).toBe("/api/photos/b/large");
    expect(screen.queryByText(/^Is another one better/)).toBeNull();
    expect(photos.photos[1]?.favouriteOf).toEqual(["seahorse"]);
    await user.click(screen.getByRole("button", { name: "Close" }));
    await user.click(screen.getByRole("link", { name: "All wildlife" }));
    const link = screen.getByRole("link", { name: /Seahorse/ });
    expect(link.querySelector("img")?.getAttribute("src")).toBe("/api/photos/b/small");
    await user.click(link);
    await user.click(grid()[0] as HTMLElement);
    await user.click(screen.getByRole("button", { name: "Remove as favourite" }));
    expect(await screen.findByText("2 of 2 · 1 May 2026, 11:00 · Seahorse")).toBeTruthy();
    expect(first()).toBe("/api/photos/a/large");
    expect(photos.photos[1]?.favouriteOf).toBeUndefined();
  });

  it("aren't mentioned where there is no storage for them", async () => {
    photos.isOn = false;
    open("/dives/reef");
    await screen.findByRole("heading", { name: "Salt Pier" });
    expect(screen.queryByText("Photos")).toBeNull();
  });

  it("are named when their dive is deleted", async () => {
    photos.photos = [photo("a"), photo("b")];
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = open("/dives/reef/edit");
    await screen.findByDisplayValue("Salt Pier");
    await user.click(screen.getByRole("button", { name: "Delete dive" }));
    expect(confirm).toHaveBeenCalledWith("Delete this dive and 2 photos for good?");
  });

  it("are the ones that are there now when they are saved, and not when the page was opened", async () => {
    photos.photos = [photo("a"), photo("b")];
    URL.createObjectURL = () => "blob:file";
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = open("/backup");
    const button = await screen.findByRole("button", { name: "Download photos" });
    photos.photos = [photo("a"), photo("c"), photo("d")];
    // Deleted right after the list was read.
    refusedPhotos.set("a", 404);
    await user.click(button);
    expect(
      await screen.findByText(
        "Saved 2 photos to your downloads, in one file. 1 left out, because their pictures are gone.",
      ),
    ).toBeTruthy();
  });

  it("stay when their dive is also part of another", async () => {
    log = [
      dive("reef", { siteName: "Salt Pier" }),
      {
        ...dive("both", {}),
        fields: {
          siteName: "Karpata",
          combined: [{ id: "reef", fields: {}, sources: [], filled: [] }],
        },
      },
    ];
    photos.photos = [photo("a")];
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = open("/dives/reef/edit");
    await screen.findByDisplayValue("Salt Pier");
    await user.click(screen.getByRole("button", { name: "Delete dive" }));
    expect(confirm).toHaveBeenCalledWith("Delete this dive for good?");
    await user.click(await screen.findByRole("link", { name: /Karpata/ }));
    await waitFor(() => expect(grid()).toHaveLength(1));
  });

  it("have a folder for each dive, also for two at one site on one day", async () => {
    log = [dive("a", { siteName: "Reef" }), dive("b", { siteName: "reef" })];
    photos.photos = [photo("one", undefined, "a"), photo("two", undefined, "b")];
    let content = new Blob();
    URL.createObjectURL = (blob) => {
      content = blob as Blob;
      return "blob:file";
    };
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = open("/backup");
    await user.click(await screen.findByRole("button", { name: "Download photos" }));
    await screen.findByText(/^Saved 2 photos/);
    const text = await content.text();
    expect(text).toContain("No date Reef/no-time.a.one.jpg");
    expect(text).toContain("No date reef (2)/no-time.b.two.jpg");
  });

  it("are put back also when one of them is refused", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    open("/backup");
    const input = await screen.findByLabelText("Files with photos");
    refusedPhotos.set("bad", 400);
    const files = ["a", "bad", "c"].map((id) => new File([jpeg], `no-time.reef.${id}.jpg`));
    fireEvent.change(input, { target: { files } });
    expect(await screen.findByText("Added 2 photos. 1 can't be opened.")).toBeTruthy();
  });

  it("can be saved to a file and put back from it", async () => {
    const tagged = {
      ...photo("a", "2026-05-01T10:00:00"),
      animals: ["Seahorse", "Crab"],
      favouriteOf: ["seahorse", "crab"],
    };
    photos.photos = [tagged, photo("b"), photo("lost", undefined, "gone")];
    let content = new Blob();
    URL.createObjectURL = (blob) => {
      content = blob as Blob;
      return "blob:file";
    };
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    const user = open("/backup");
    await user.click(await screen.findByRole("button", { name: "Download photos" }));
    expect(await screen.findByText("Saved 3 photos to your downloads, in one file.")).toBeTruthy();

    vi.spyOn(window, "confirm").mockReturnValue(true);
    cleanup();
    // Chosen since. It isn't tagged with the other one any more, so that doesn't count.
    const newer = { ...photo("b"), animals: ["Crab"], favouriteOf: ["crab", "seahorse"] };
    log = [
      dive("reef", { siteName: "Salt Pier", wildlife: [{ name: "Seahorse" }, { name: "Crab" }] }),
    ];
    photos.photos = [newer];
    open("/backup");
    const input = await screen.findByLabelText("Files with photos");
    const zip = new File([content], "photos.zip", { type: "application/zip" });
    fireEvent.change(input, { target: { files: [zip, file("other.jpg")] } });
    expect(
      await screen.findByText(
        "Added 1 photo. 1 already here. 1 not added, because their dive isn't in your log. If you haven't put your dives back yet, do that first. Not a backup of photos: 1 of the 2 files you chose.",
      ),
    ).toBeTruthy();
    expect(photos.photos).toEqual([newer, { ...tagged, favouriteOf: ["seahorse"] }]);
  });
});

describe("the page with all photos", () => {
  beforeEach(() => {
    const small = new Blob([jpeg]);
    // Its name says when it was taken: "0410.jpg".
    vi.spyOn(pictures, "prepare").mockImplementation(async (from) => {
      const { name } = from as File;
      const time = name.match(/^(\d\d)(\d\d)/);
      return {
        photo: {
          id: name.replace(".jpg", ""),
          width: 2048,
          height: 1365,
          ...(time && { takenAt: `2026-05-01T${time[1]}:${time[2]}:00` }),
        },
        small,
        large: small,
      };
    });
    URL.createObjectURL = () => "blob:picture";
    URL.revokeObjectURL = () => {};
    log = [
      dive("morning", { siteName: "Salt Pier", date: "2026-05-01", entryTime: "10:00" }),
      dive("noon", { siteName: "Karpata", date: "2026-05-01", entryTime: "13:00" }),
    ];
  });
  const choose = async (...names: string[]) => {
    const files = names.map((name) => new File([name], `${name}.jpg`));
    fireEvent.change(await screen.findByLabelText("Photos to add"), { target: { files } });
  };
  const saved = () =>
    photos.photos.map(({ id, dive: of, takenAt }) => [id, of, takenAt?.slice(11)]);

  it("sorts what is added by its time, with another clock if that fits better", async () => {
    const user = open("/photos");
    await choose("0410", "0420", "0710", "untimed");
    expect(await screen.findByText("4 photos without a dive. See below.")).toBeTruthy();
    expect(photos.photos).toEqual([]);
    await user.click(screen.getByRole("button", { name: "Correct the clock" }));
    await user.click(screen.getByRole("button", { name: "10:20" }));
    await user.click(screen.getByRole("button", { name: "Add 2 photos" }));
    expect(
      await screen.findByText("Added 2 photos. 1 photo without a dive. See below."),
    ).toBeTruthy();
    expect(saved()).toEqual([
      ["0410", "morning", "10:10:00"],
      ["0710", "noon", "13:10:00"],
    ]);
    // Newest dive first.
    expect(
      screen.getAllByRole("link", { name: /1 May 2026/ }).map((one) => one.textContent),
    ).toEqual(["Karpata, 1 May 2026, 13:00", "Salt Pier, 1 May 2026, 10:00"]);
    await user.selectOptions(screen.getByLabelText("Dive for: No time recorded"), "noon");
    await user.click(screen.getByRole("button", { name: "Add 1 photo" }));
    expect(await screen.findByText("Added 1 photo.")).toBeTruthy();
    expect(saved().at(-1)).toEqual(["untimed", "noon", undefined]);
    // The dive picked for those isn't meant for the next ones.
    await choose("later");
    expect(await screen.findByText(/1 photo without a dive/)).toBeTruthy();
  });

  it("asks again about photos chosen after a dive was picked", async () => {
    const user = open("/photos");
    await choose("untimed-1");
    const boxes = () => screen.getAllByLabelText(/^Dive for: /) as HTMLSelectElement[];
    await user.selectOptions(await screen.findByLabelText(/^Dive for: /), "noon");
    await choose("untimed-2");
    expect(await screen.findByText(/1 photo without a dive/)).toBeTruthy();
    expect(boxes().map(({ value }) => value)).toEqual(["noon", ""]);
    expect(screen.getByRole("button", { name: "Add 1 photo" })).toBeTruthy();
    await user.selectOptions(boxes()[1] as HTMLElement, "noon");
    expect(boxes().map(({ value }) => value)).toEqual(["noon", "noon"]);
  });

  it("keeps the answer that photos go to no dive yet with those photos", async () => {
    const user = open("/photos");
    await choose("1020");
    await user.selectOptions(await screen.findByLabelText(/^Dive for: Salt Pier/), "");
    await choose("1010", "1030");
    expect(await screen.findByText(/1 photo without a dive/)).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Add 2 photos" }));
    await screen.findByText(/^Added 2 photos/);
    expect(saved().map(([id]) => id)).toEqual(["1010", "1030"]);
    // It isn't offered for that dive again.
    expect(screen.queryByRole("button", { name: /^Add \d/ })).toBeNull();
  });

  it("keeps photos whose dive was deleted on another device, and adds the others", async () => {
    const user = open("/photos");
    refusedPhotos.set("1010", 404);
    await choose("1010", "1020", "1310");
    await user.click(await screen.findByRole("button", { name: "Add 3 photos" }));
    expect(await screen.findByText(/^Added 1 photo. 2 photos not added. Their dive/)).toBeTruthy();
    expect(saved().map(([id]) => id)).toEqual(["1310"]);
    expect(screen.getByRole("button", { name: "10:20" })).toBeTruthy();
  });

  it("keeps those that were left out, so they can go to another dive", async () => {
    const user = open("/photos");
    await choose("untimed-1", "untimed-2");
    const press = async (name: RegExp) =>
      user.click((await screen.findAllByRole("button", { name }))[0] as HTMLElement);
    await press(/^No time$/);
    const box = () => screen.getByLabelText(/^Dive for: /) as HTMLSelectElement;
    await user.selectOptions(box(), "noon");
    await press(/^Add 1 photo$/);
    await screen.findByText("Added 1 photo.");
    expect(box().value).toBe("");
    await press(/left out/);
    await user.selectOptions(box(), "morning");
    await press(/^Add 1 photo$/);
    await waitFor(() =>
      expect(saved().map(([id, on]) => [id, on])).toEqual([
        ["untimed-2", "noon"],
        ["untimed-1", "morning"],
      ]),
    );
  });

  it("adds the others when one of them is refused", async () => {
    const user = open("/photos");
    refusedPhotos.set("1010", 409);
    await choose("1010", "1020");
    await user.click(await screen.findByRole("button", { name: "Add 2 photos" }));
    expect(await screen.findByText("Added 1 photo. 1 photo not added. No.")).toBeTruthy();
    expect(saved()).toEqual([["1020", "morning", "10:20:00"]]);
  });

  it("keeps what couldn't be added, and asks before it is dropped", async () => {
    const user = open("/photos");
    refusedPhotos.set("1020", 507);
    await choose("1010", "1020", "1030");
    await user.click(await screen.findByRole("button", { name: "Add 3 photos" }));
    expect(await screen.findByText("Added 1 photo. No. The rest is still here.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Add 2 photos" })).toBeTruthy();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    await user.click(screen.getByRole("link", { name: "Wildlife" }));
    expect(confirm).toHaveBeenCalledWith("Leave without adding the photos you chose?");
    expect(screen.getByRole("heading", { name: "Photos" })).toBeTruthy();
  });

  describe("from Google Photos", () => {
    const BUTTON = "Choose from Google Photos";
    const picked = (id: string, name: string, type = "PHOTO") => ({
      id,
      type,
      mediaFile: { baseUrl: `https://lh3.googleusercontent.com/${id}`, filename: name },
    });
    let channel: BroadcastChannel;
    /** What Google's window would do: come back to our page with an answer, and be told where to go. */
    let answered: boolean;
    /** What our server says instead of giving this photo. */
    let refusal: { of: string; status: number } | undefined;
    let forgotten: number;
    let wentTo: string | undefined;
    let polls: number;

    beforeEach(() => {
      photos.google = "1-a.apps.googleusercontent.com";
      answered = true;
      refusal = undefined;
      forgotten = 0;
      wentTo = undefined;
      polls = 0;
      channel = new BroadcastChannel("google-photos");
      const arrive = (address: string) => {
        const state = new URL(address).searchParams.get("state");
        channel.onmessage = ({ data }) => {
          if (data.to === state) wentTo = data.go;
        };
        channel.postMessage({ state, ...(answered && { code: "a-code" }) });
      };
      vi.spyOn(window, "open").mockImplementation((address) => {
        if (address) arrive(String(address));
        const location = {
          set href(to: string) {
            arrive(to);
          },
        };
        return { location } as unknown as Window;
      });
      vi.stubGlobal(
        "fetch",
        vi.fn(async (address: string, init: RequestInit = {}) => {
          if (address === "/api/google-photos/key") {
            // Too short to be used again.
            return Response.json({ access_token: "the-key", expires_in: 60 });
          }
          if (address === "/api/google-photos") {
            const { url, token } = JSON.parse(String(init.body));
            if (refusal && url.includes(refusal.of)) {
              return Response.json({ error: "No photo." }, { status: refusal.status });
            }
            return new Response(`${token} ${url}`);
          }
          if (!address.startsWith("https://photospicker.googleapis.com/v1/")) {
            return answer(address, init);
          }
          const rest = address.split("/v1/")[1] as string;
          if (init.method === "DELETE") {
            forgotten++;
            return Response.json({});
          }
          if (init.method === "POST") {
            return Response.json({
              id: "one",
              pickerUri: "https://photos.google.com/picker/one",
              pollingConfig: { pollInterval: "0.1s", timeoutIn: "900s" },
            });
          }
          if (rest === "sessions/one") {
            return Response.json({
              id: "one",
              pollingConfig: { pollInterval: "0.1s" },
              mediaItemsSet: ++polls > 1,
            });
          }
          return Response.json(
            rest.includes("pageToken")
              ? { mediaItems: [picked("b", "b.jpg"), picked("v", "v.mp4", "VIDEO")] }
              : { mediaItems: [picked("a", "a.jpg")], nextPageToken: "more" },
          );
        }),
      );
      vi.spyOn(pictures, "prepare").mockImplementation(async (from, { name = "" } = {}) => {
        const text = await from.text();
        expect(text).toMatch(/^the-key https:.*=d$/);
        const small = new Blob([jpeg]);
        const takenAt = text.includes("/a=") ? "2026-05-01T10:10:00" : "2026-05-01T13:10:00";
        return { photo: { id: name, width: 9, height: 9, takenAt }, small, large: small };
      });
    });
    afterEach(() => channel.close());

    it("sorts what was picked like any other, and knows it again", async () => {
      const user = open("/photos");
      await user.click(await screen.findByRole("button", { name: BUTTON }));
      expect(await screen.findByText("Can't be opened as a photo: v.mp4.")).toBeTruthy();
      expect(wentTo).toBe("https://photos.google.com/picker/one/autoclose");
      await user.click(screen.getByRole("button", { name: "Add 2 photos" }));
      await screen.findByText("Added 2 photos.");
      expect(saved().map(([, of]) => of)).toEqual(["morning", "noon"]);
      await user.click(screen.getByRole("button", { name: BUTTON }));
      expect(await screen.findByText(/^2 photos in your log or in this list already/)).toBeTruthy();
    });

    it("says so if it wasn't allowed", async () => {
      answered = false;
      const user = open("/dives/noon");
      await user.click(await screen.findByRole("button", { name: BUTTON }));
      expect(await screen.findByText(/wasn't allowed, so nothing was chosen/)).toBeTruthy();
      expect(screen.getByRole("button", { name: BUTTON })).toBeTruthy();
    });

    it("leaves out one that Google doesn't give, and takes the others", async () => {
      refusal = { of: "/a=", status: 502 };
      const user = open("/photos");
      await user.click(await screen.findByRole("button", { name: BUTTON }));
      expect(
        await screen.findByText(/Couldn't be fetched from Google Photos: a.jpg. Try again.$/),
      ).toBeTruthy();
      expect(screen.getByRole("button", { name: "Add 1 photo" })).toBeTruthy();
      cleanup();
      open("/dives/noon");
      await user.click(await screen.findByRole("button", { name: BUTTON }));
      expect(
        await screen.findByText(
          /^Added 1 photo.*Couldn't be fetched from Google Photos: a.jpg. Try again.$/,
        ),
      ).toBeTruthy();
      expect(saved().map(([, of]) => of)).toEqual(["noon"]);
    });

    it("waits its turn while photos from this device are added, and the other way round", async () => {
      const readGoogle = vi.mocked(pictures.prepare).getMockImplementation();
      let going = 0;
      let most = 0;
      vi.mocked(pictures.prepare).mockImplementation(async (from, known) => {
        most = Math.max(most, ++going);
        await new Promise((done) => setTimeout(done, 300));
        going--;
        if (known) return readGoogle?.(from, known);
        const small = new Blob([jpeg]);
        return { photo: { id: (from as File).name, width: 9, height: 9 }, small, large: small };
      });
      const user = open("/dives/noon");
      const input = await screen.findByLabelText("Photos to add");
      await user.click(screen.getByRole("button", { name: BUTTON }));
      const fromHere = (name: string) =>
        fireEvent.change(input, { target: { files: [new File([name], name)] } });
      // While Google's window is open, and again once its photos are being added.
      fromHere("first");
      await waitFor(() => expect(photos.photos.length).toBe(2), { timeout: 5000 });
      fromHere("last");
      await waitFor(() => expect(photos.photos.length).toBe(4), { timeout: 5000 });
      expect(photos.photos.map(({ id }) => id.length > 5)).toEqual([false, true, true, false]);
      expect(most).toBe(1);
      expect(forgotten).toBe(1);
    });

    it.each(["/dives/noon", "/photos"])("says what became of both lots at %s", async (page) => {
      refusal = { of: "/a=", status: 502 };
      const readGoogle = vi.mocked(pictures.prepare).getMockImplementation();
      vi.mocked(pictures.prepare).mockImplementation(async (from, known) => {
        await new Promise((done) => setTimeout(done, 300));
        return known && readGoogle?.(from, known);
      });
      const user = open(page);
      const input = await screen.findByLabelText("Photos to add");
      await user.click(screen.getByRole("button", { name: BUTTON }));
      await screen.findByText(/^(Adding|Reading) 2 of/, undefined, { timeout: 2500 });
      fireEvent.change(input, { target: { files: [new File([""], "notes.txt")] } });
      expect(
        await screen.findByText(
          /Google Photos: a.jpg. Try again. Can't be opened as a photo: notes.txt.$/,
          undefined,
          { timeout: 2000 },
        ),
      ).toBeTruthy();
    });

    it("says what Google refused beside what became of photos that were being read", async () => {
      let finish = () => {};
      vi.mocked(pictures.prepare).mockImplementation(
        () => new Promise((done) => (finish = () => done(undefined))),
      );
      const user = open("/dives/noon");
      const input = await screen.findByLabelText("Photos to add");
      vi.mocked(window.open).mockImplementation(() => {
        // The device's own window was open already, and gives its photo first.
        fireEvent.change(input, { target: { files: [new File([""], "notes.txt")] } });
        return null;
      });
      await user.click(screen.getByRole("button", { name: BUTTON }));
      await screen.findByText("Adding 1 of 1…");
      expect(screen.queryByText(/^The browser didn't open/)).toBeNull();
      finish();
      const both = await screen.findByText(/Can't be opened as a photo: notes.txt./);
      expect(both.textContent).toMatch(/The browser didn't open Google's window/);
    });

    it.each(["/dives/noon", "/photos"])(
      "says both if this device's were done first at %s",
      async (page) => {
        refusal = { of: "/a=", status: 502 };
        polls = -1000;
        const user = open(page);
        const input = await screen.findByLabelText("Photos to add");
        const readGoogle = vi.mocked(pictures.prepare).getMockImplementation();
        vi.mocked(pictures.prepare).mockImplementation(
          async (from, known) => known && readGoogle?.(from, known),
        );
        await user.click(screen.getByRole("button", { name: BUTTON }));
        fireEvent.change(input, { target: { files: [new File([""], "notes.txt")] } });
        await screen.findByText("Can't be opened as a photo: notes.txt.");
        polls = 1;
        expect(
          await screen.findByText(
            /^Can't be opened as a photo: notes.txt..*Google Photos: a.jpg. Try again.$/,
            undefined,
            { timeout: 3000 },
          ),
        ).toBeTruthy();
      },
    );

    it("says that Google refused beside what became of photos from this device", async () => {
      polls = -1000;
      const user = open("/dives/noon");
      const input = await screen.findByLabelText("Photos to add");
      vi.mocked(pictures.prepare).mockResolvedValue(undefined);
      await user.click(screen.getByRole("button", { name: BUTTON }));
      fireEvent.change(input, { target: { files: [new File([""], "notes.txt")] } });
      await screen.findByText("Can't be opened as a photo: notes.txt.");
      await waitFor(() => expect(wentTo).toBeTruthy());
      vi.mocked(fetch).mockImplementation(async () => Response.json({}, { status: 403 }));
      expect(
        await screen.findByText(/^Can't be opened as a photo: notes.txt. .*Google/, undefined, {
          timeout: 3000,
        }),
      ).toBeTruthy();
    });

    it("keeps what became of photos from this device beside what Google said", async () => {
      vi.mocked(window.open).mockReturnValue(null);
      const user = open("/dives/noon");
      await user.click(await screen.findByRole("button", { name: BUTTON }));
      expect(await screen.findByText(/^The browser didn't open Google's window/)).toBeTruthy();
      vi.mocked(window.open).mockReturnValue({ location: {} } as Window);
      await user.click(screen.getByRole("button", { name: BUTTON }));
      vi.mocked(pictures.prepare).mockResolvedValue(undefined);
      const input = screen.getByLabelText("Photos to add");
      fireEvent.change(input, { target: { files: [new File([""], "notes.txt")] } });
      await screen.findByText("Can't be opened as a photo: notes.txt.");
      await user.click(screen.getByRole("button", { name: "Stop waiting for Google Photos" }));
      expect(screen.getByText("Can't be opened as a photo: notes.txt.")).toBeTruthy();
    });

    it("stops waiting when the page is left", async () => {
      polls = -1000;
      const user = open("/photos");
      await user.click(await screen.findByRole("button", { name: BUTTON }));
      await waitFor(() => expect(wentTo).toBeTruthy());
      await user.click(screen.getByRole("link", { name: "Wildlife" }));
      await waitFor(() => expect(forgotten).toBe(1));
    });

    it("stops once Google gives no more, and says why", async () => {
      refusal = { of: "/a=", status: 503 };
      const user = open("/photos");
      await user.click(await screen.findByRole("button", { name: BUTTON }));
      expect(
        await screen.findByText("Stopped at a.jpg. No photo. Choose it and the rest again."),
      ).toBeTruthy();
      expect(screen.queryByRole("button", { name: /^Add \d/ })).toBeNull();
    });

    it("can stop waiting, since closing Google's window can't be seen", async () => {
      vi.mocked(window.open).mockReturnValue({ location: {} } as Window);
      const user = open("/photos");
      await user.click(await screen.findByRole("button", { name: BUTTON }));
      await user.click(screen.getByRole("button", { name: "Stop waiting for Google Photos" }));
      expect(screen.getByRole("button", { name: BUTTON })).toBeTruthy();
      expect(screen.queryByText(/Pick photos in Google's window/)).toBeNull();
    });

    it("isn't offered where it wasn't set up", async () => {
      photos.google = undefined;
      open("/photos");
      await screen.findByRole("button", { name: "Choose photos" });
      expect(screen.queryByRole("button", { name: BUTTON })).toBeNull();
    });
  });

  it("says what to do first when there are no dives", async () => {
    log = [];
    open("/photos");
    const notice = within(await screen.findByText(/so add those first/));
    expect(notice.getByRole("link", { name: "Add dive" }).getAttribute("href")).toBe("/dives/new");
    expect(screen.queryByLabelText("Photos to add")).toBeNull();
  });

  it("isn't linked where there is no storage for them", async () => {
    photos.isOn = false;
    open("/dives");
    await screen.findByText("Karpata");
    expect(screen.queryByRole("link", { name: "Photos" })).toBeNull();
  });
});

describe("a reference photo of a dive site", () => {
  let credit: Credit | undefined;

  beforeEach(() => {
    credit = { title: "File:Reef 1.jpg", by: "Ana", licence: "CC BY 4.0" };
    log = [
      dive("reef", { siteName: "Salt Pier", place: "Bonaire" }),
      dive("again", { siteName: "salt pier", place: "Bonaire" }),
      dive("else", { siteName: "Salt Pier", place: "Curaçao" }),
    ];
  });

  it("that was kept shows on every dive there, with its credit", async () => {
    photos.photos = [{ id: "ref", dive: "reef", width: 1, height: 1, ...(credit && { credit }) }];
    open("/dives/reef");
    expect(
      await screen.findByText(/^Reference photo, not from your dive. “Reef 1” by Ana/),
    ).toBeTruthy();
    expect(screen.getByRole("link", { name: "CC BY 4.0" }).getAttribute("href")).toBe(
      "https://creativecommons.org/licenses/by/4.0/",
    );
    // It isn't one of the diver's own.
    expect(screen.queryAllByRole("button", { name: /^\d of \d/ })).toHaveLength(0);
    cleanup();
    open("/dives/again");
    expect(await screen.findByText(/^Reference photo, not from your dive/)).toBeTruthy();
    cleanup();
    open("/dives/else");
    await screen.findByRole("heading", { name: "Salt Pier" });
    expect(screen.queryByText("Photo of the site")).toBeNull();
  });

  it("can be removed, and then the page says so", async () => {
    const own = { id: "own", dive: "else", width: 1, height: 1 };
    photos.photos = [{ ...own, id: "ref", dive: "reef", ...(credit && { credit }) }, own];
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = open("/dives/again");
    await user.click(await screen.findByRole("button", { name: "Remove" }));
    expect(confirm).toHaveBeenCalledWith("Remove it from all your dives at this site for good?");
    expect(await screen.findByText("Removed.")).toBeTruthy();
    expect(document.activeElement?.textContent).toBe("Photo of the site");
    expect(screen.queryByRole("button", { name: "Remove" })).toBeNull();
    expect(photos.photos).toEqual([own]);
    cleanup();
    open("/dives/again");
    await screen.findByRole("heading", { name: "salt pier" });
    expect(screen.queryByText("Photo of the site")).toBeNull();
  });

  it("makes way for an older one when it is removed, and the page says so", async () => {
    const kept = { width: 1, height: 1, ...(credit && { credit }) };
    photos.photos = [
      { ...kept, id: "old", dive: "reef" },
      { ...kept, id: "new", dive: "again" },
    ];
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = open("/dives/reef");
    await user.click(await screen.findByRole("button", { name: "Remove" }));
    expect(await screen.findByText("Removed. This is an older one.")).toBeTruthy();
    expect(photos.photos.map(({ id }) => id)).toEqual(["old"]);
  });

  it("shows on a dive with photos of one's own only if it was chosen there", async () => {
    const own = (of: string) => ({ id: `own-${of}`, dive: of, width: 1, height: 1 });
    photos.photos = [
      { ...own("reef"), id: "ref", ...(credit && { credit }) },
      own("reef"),
      own("again"),
    ];
    open("/dives/reef");
    expect(await screen.findByText(/^Reference photo/)).toBeTruthy();
    cleanup();
    open("/dives/again");
    await screen.findByRole("button", { name: /^1 of 1/ });
    expect(screen.queryByText("Photo of the site")).toBeNull();
  });

  it("is in the backup with its credit", async () => {
    const photo = { id: "ref", dive: "reef", width: 2048, height: 1365, ...(credit && { credit }) };
    photos.photos = [photo];
    vi.spyOn(pictures, "prepareAgain").mockImplementation(async (large, known) => ({
      photo: { ...known, width: 2048, height: 1365 },
      small: new Blob([jpeg]),
      large,
    }));
    let content = new Blob();
    URL.createObjectURL = (blob) => {
      content = blob as Blob;
      return "blob:file";
    };
    URL.revokeObjectURL = () => {};
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const user = open("/backup");
    await user.click(await screen.findByRole("button", { name: "Download photos" }));
    await screen.findByText("Saved 1 photo to your downloads, in one file.");
    photos.photos = [];
    const zip = new File([content], "photos.zip");
    fireEvent.change(screen.getByLabelText("Files with photos"), { target: { files: [zip] } });
    expect(await screen.findByText("Added 1 photo.")).toBeTruthy();
    expect(photos.photos).toEqual([photo]);

    // One that was chosen since isn't replaced by an older one.
    photos.photos = [{ ...photo, id: "newer", dive: "again" }];
    cleanup();
    open("/backup");
    fireEvent.change(await screen.findByLabelText("Files with photos"), {
      target: { files: [zip] },
    });
    expect(await screen.findByText("Added 0 photos. 1 already here.")).toBeTruthy();
  });

  it("isn't put back without its credit, and the page says so", async () => {
    log = [dive("reef", {})];
    const writer = new ZipWriter();
    const name = "x/reference.reef.ref.jpg";
    const parts = [writer.add(name, jpeg), jpeg, writer.finish()] as BlobPart[];
    open("/backup");
    fireEvent.change(await screen.findByLabelText("Files with photos"), {
      target: { files: [new File(parts, "photos.zip")] },
    });
    expect(
      await screen.findByText(
        "Added 0 photos. 1 not added, because the file doesn't say who took it.",
      ),
    ).toBeTruthy();
  });

  it("is named before its dive is deleted", async () => {
    photos.photos = [{ id: "ref", dive: "reef", width: 1, height: 1, ...(credit && { credit }) }];
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = open("/dives/reef/edit");
    await screen.findByDisplayValue("Salt Pier");
    await user.click(screen.getByRole("button", { name: "Delete dive" }));
    expect(confirm).toHaveBeenCalledWith("Delete this dive and its photo of the site for good?");
  });
});

describe("training", () => {
  const course = (id: string, fields: DiveFields = {}) =>
    dive(id, { purpose: "training", course: "Rescue", ...fields });

  it("adds a certification from the list of courses, with a link to it", async () => {
    log = [];
    const user = open("/training");
    await user.click(await screen.findByRole("link", { name: "Add a certification or goal" }));
    await user.type(screen.getByLabelText("Certification or goal"), "deep");
    await user.click(await screen.findByRole("button", { name: "Deep Diver, PADI" }));
    await user.type(screen.getByLabelText("Year"), "2019");
    await user.type(screen.getByLabelText("Where"), "Gozo");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByRole("heading", { name: "Since 2019" })).toBeTruthy();
    expect(training.entries).toEqual([
      {
        id: expect.any(String),
        kind: "earned",
        name: "Deep Diver",
        agency: "PADI",
        place: "Gozo",
        date: "2019",
      },
    ]);
    const link = screen.getByRole("link", { name: /^Deep Diver: at PADI/ });
    expect(link.getAttribute("href")).toBe("https://www.padi.com/courses/deep-diver");
  });

  it("saves one with nothing filled in", async () => {
    const user = open("/training/new");
    await user.click(await screen.findByRole("button", { name: "Save" }));
    expect(await screen.findByRole("link", { name: "Name not recorded" })).toBeTruthy();
    expect(training.entries).toEqual([{ id: expect.any(String), kind: "earned" }]);
  });

  it("offers to add a course that dives were made for, and then shows them with it", async () => {
    log = [course("one", { siteName: "The quarry", maxDepthMeters: 9, date: "2020-05-02" })];
    const user = open("/training");
    await screen.findByText(/^You have training dives for Rescue/);
    await user.click(screen.getByRole("link", { name: "Add it" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click(await screen.findByRole("link", { name: "Rescue" }));
    expect(await screen.findByRole("heading", { name: "1 training dive" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "The quarry" })).toBeTruthy();
    expect(document.querySelector(".training-dives.columns-pouring")).not.toBeNull();
    expect(document.querySelector(".waterline")).not.toBeNull();
  });

  it("ticks off what to do first", async () => {
    const todo = [
      { text: "Medical form", isDone: false },
      { text: "Theory", isDone: true },
    ];
    training.entries = [{ id: "plan", kind: "planned", name: "Rescue Diver", todo }];
    const user = open("/training");
    await user.click(await screen.findByRole("checkbox", { name: "Medical form" }));
    await waitFor(() => expect(training.entries[0]?.todo?.[0]?.isDone).toBe(true));
    // The form keeps what was ticked.
    await user.click(screen.getByRole("link", { name: "Change the plan" }));
    await user.type(screen.getByLabelText("To do first"), "\nPack");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(training.entries[0]?.todo).toEqual([
        { text: "Medical form", isDone: true },
        { text: "Theory", isDone: true },
        { text: "Pack", isDone: false },
      ]),
    );
  });

  it("keeps every tick, however fast they come and in whichever list", async () => {
    const steps = (...texts: string[]) => texts.map((text) => ({ text, isDone: false }));
    training.entries = [
      { id: "plan", kind: "planned", todo: steps("A", "B"), classwork: steps("C") },
    ];
    const user = open("/training");
    await screen.findByRole("checkbox", { name: "A" });
    let answerAll = () => {};
    hold = new Promise((done) => {
      answerAll = done;
    });
    for (const name of ["A", "B", "C"]) await user.click(screen.getByRole("checkbox", { name }));
    expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "B" }).checked).toBe(true);
    answerAll();
    await waitFor(() => expect(training.version).toBe(3));
    const [plan] = training.entries;
    expect([...(plan?.todo ?? []), ...(plan?.classwork ?? [])].every((one) => one.isDone)).toBe(
      true,
    );
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("ticks one of two steps with the same text, also right after adding the second", async () => {
    training.entries = [{ id: "a", kind: "planned", todo: [{ text: "Pool", isDone: false }] }];
    const user = open("/training/a/edit");
    await user.type(await screen.findByLabelText("To do first"), "\nPool");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await user.click((await screen.findAllByRole("checkbox"))[1] as HTMLElement);
    await waitFor(() => expect(training.version).toBe(2));
    expect(training.entries[0]?.todo?.map(({ isDone }) => isDone)).toEqual([false, true]);
  });

  it("sends nothing more behind a tick that gets no answer, until the next try", async () => {
    const todo = ["A", "B"].map((text) => ({ text, isDone: false }));
    training.entries = [{ id: "a", kind: "planned", todo }];
    const user = open("/training");
    await screen.findByRole("checkbox", { name: "A" });
    let fail = () => {};
    const stalled = new Promise<Response>((_, reject) => {
      fail = () => reject(new TypeError("Failed to fetch"));
    });
    answer.mockImplementationOnce(() => stalled);
    answer.mockClear();
    await user.click(screen.getByRole("checkbox", { name: "A" }));
    await user.click(screen.getByRole("checkbox", { name: "B" }));
    fail();
    await screen.findByRole("alert");
    await waitFor(() =>
      expect(screen.getByRole<HTMLInputElement>("checkbox", { name: "B" }).checked).toBe(false),
    );
    expect(answer).toHaveBeenCalledTimes(1);
    await user.click(screen.getByRole("checkbox", { name: "B" }));
    await waitFor(() => expect(training.entries[0]?.todo?.[1]?.isDone).toBe(true));
  });

  it("never saves over what was changed in the same one elsewhere", async () => {
    training.entries = [{ id: "a", kind: "earned", name: "Deep Diver" }];
    const user = open("/training/a/edit");
    await user.type(await screen.findByLabelText("Where"), "Gozo");
    training = { version: 5, entries: [{ id: "a", kind: "earned", notes: "Elsewhere" }] };
    for (const _ of [1, 2]) {
      await user.click(screen.getByRole("button", { name: "Save" }));
      await screen.findByText(/changed or deleted somewhere else/);
    }
    expect(training.entries).toEqual([{ id: "a", kind: "earned", notes: "Elsewhere" }]);
  });

  it("tries again after a lost answer, with or without a change since", async () => {
    training.entries = [{ id: "a", kind: "earned", name: "Deep Diver" }];
    const user = open("/training/a/edit");
    const where = await screen.findByLabelText("Where");
    const loseAnswer = () =>
      answer.mockImplementationOnce(async (address, init) => {
        await answer(address, init);
        throw new TypeError("Failed to fetch");
      });
    await user.type(where, "Gozo");
    loseAnswer();
    await user.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/may not be saved yet/);
    expect(training.version).toBe(1);
    await user.type(where, " and Malta");
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(training.entries[0]?.place).toBe("Gozo and Malta"));
    cleanup();

    const again = open("/training/a/edit");
    await again.type(await screen.findByLabelText("Agency"), "SSI");
    loseAnswer();
    await again.click(screen.getByRole("button", { name: "Save" }));
    await screen.findByText(/may not be saved yet/);
    const { version } = training;
    await again.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(window.location.pathname).toBe("/training"));
    // It was there already, so it wasn't saved again.
    expect(training.version).toBe(version);
  });

  it("shows the months of a year with only a goal in one of them", async () => {
    training.entries = [{ id: "a", kind: "goal", name: "Far", date: "2029-06" }];
    open("/training");
    await screen.findByText("Jun");
    expect(screen.queryByText("No month yet")).toBeNull();
  });

  it("saves beside what was changed in another one elsewhere", async () => {
    training.entries = [{ id: "a", kind: "earned", name: "Deep Diver" }];
    const user = open("/training/a/edit");
    await user.type(await screen.findByLabelText("Where"), "Gozo");
    training = { version: 5, entries: [...training.entries, { id: "b", kind: "goal" }] };
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(training.version).toBe(6));
    expect(training.entries).toMatchObject([{ id: "a", place: "Gozo" }, { id: "b" }]);
  });

  it("forgets that a course is taught without dives when another is picked", async () => {
    const user = open("/training/new");
    const name = await screen.findByLabelText("Certification or goal");
    await user.type(name, "first resp");
    await user.click(await screen.findByRole("button", { name: /^Emergency First Response/ }));
    await user.clear(name);
    await user.type(name, "deep");
    await user.click(await screen.findByRole("button", { name: "Deep Diver, PADI" }));
    await user.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(training.entries).toHaveLength(1));
    expect(training.entries[0]).not.toHaveProperty("isDry");
  });

  it("is in the backup that is downloaded", async () => {
    training = { version: 1, entries: [{ id: "a", kind: "earned", name: "Deep Diver" }] };
    let saved: Blob | undefined;
    URL.createObjectURL = (blob) => {
      saved = blob as Blob;
      return "blob:file";
    };
    URL.revokeObjectURL = () => {};
    const user = open("/backup");
    await user.click(await screen.findByRole("button", { name: "Download your dives" }));
    await waitFor(() => expect(saved).toBeTruthy());
    expect(JSON.parse((await saved?.text()) ?? "").training).toEqual(training.entries);
  });

  it("asks about a plan whose time has passed", async () => {
    training.entries = [{ id: "plan", kind: "planned", name: "Rescue Diver", date: "2020-03" }];
    const user = open("/training");
    await screen.findByText("Did you finish Rescue Diver? It was planned for March 2020.");
    await user.click(screen.getByRole("link", { name: "Yes, I have it" }));
    await user.click(await screen.findByRole("button", { name: "Save" }));
    await screen.findByRole("heading", { name: "1 earned" });
    expect(training.entries).toMatchObject([{ kind: "earned", date: "2020-03" }]);
  });

  it("keeps classroom work, and no dives, for one that is taught without them", async () => {
    log = [course("one", { course: "EFR" })];
    const user = open("/training/new");
    await user.type(await screen.findByLabelText("Certification or goal"), "first resp");
    await user.click(await screen.findByRole("button", { name: /^Emergency First Response/ }));
    await user.type(screen.getByLabelText("Classroom work"), "Theory\nExam");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Classroom only")).toBeTruthy();
    await user.click(screen.getByRole("link", { name: "Emergency First Response" }));
    expect(await screen.findByRole("heading", { name: "Classroom work" })).toBeTruthy();
    expect(screen.getByText("Exam")).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /training dive/i })).toBeNull();
  });

  it("shows how far a goal is", async () => {
    training.entries = [
      {
        id: "goal",
        kind: "goal",
        name: "Master Scuba Diver",
        agency: "PADI",
        dives: 50,
        specialties: 5,
      },
      { id: "deep", kind: "earned", name: "Deep Diver", agency: "PADI" },
    ];
    open("/training");
    expect(await screen.findByText("1 of 50")).toBeTruthy();
    expect(screen.getByText("1 of 5")).toBeTruthy();
  });

  it("says what is wrong, and deletes only after asking", async () => {
    training.entries = [{ id: "a", kind: "earned", name: "Deep Diver" }];
    const user = open("/training/a/edit");
    await user.type(await screen.findByLabelText("Day"), "3");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Add the year too.")).toBeTruthy();
    expect(training.version).toBe(0);
    vi.stubGlobal("confirm", () => false);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    expect(training.entries).toHaveLength(1);
    vi.stubGlobal("confirm", () => true);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await waitFor(() => expect(training.entries).toEqual([]));
  });

  it("comes back from a backup, and leaves what is here", async () => {
    training = { version: 1, entries: [{ id: "a", kind: "earned", name: "Mine" }] };
    const user = open("/backup");
    const backup = writeBackup(
      [],
      [],
      [
        { id: "a", kind: "earned", name: "Old" },
        { id: "b", kind: "goal", dives: 100 },
      ],
      new Date(),
    );
    await user.upload(
      document.querySelector('input[type="file"]') as HTMLInputElement,
      new File([backup], "backup.json", { type: "application/json" }),
    );
    await screen.findByText(/Put back your training/);
    expect(training.entries.map(({ name }) => name)).toEqual(["Mine", undefined]);
  });
});
