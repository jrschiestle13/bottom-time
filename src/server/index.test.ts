import { readdirSync, readFileSync } from "node:fs";
import type { D1Database } from "@cloudflare/workers-types";
import { Miniflare } from "miniflare";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { SavedDive } from "../core/backup";
import type { Regroup } from "../core/match";
import { MOST_PHOTO_BYTES, type Photo, photoHead } from "../core/photos";
import type { StoredDive } from "../core/source";
import worker, { type Env } from "./index";

// The real database engine, in memory, set up by the real migrations.
let env: Env;
let runtime: Miniflare | undefined;

const statements = (sql: string) =>
  sql
    .replace(/--.*$/gm, "")
    .split(";")
    .map((statement) => statement.trim())
    .filter(Boolean);

async function migrate(db: D1Database) {
  for (const file of readdirSync("migrations").sort()) {
    const sql = readFileSync(`migrations/${file}`, "utf8");
    await db.batch(statements(sql).map((statement) => db.prepare(statement)));
  }
}

beforeAll(async () => {
  runtime = new Miniflare({
    workers: [
      {
        config: {
          name: "test",
          compatibilityDate: "2026-12-01",
          manifest: {
            mainModule: "index.js",
            modules: { "index.js": { type: "esm", contents: "export default {}" } },
          },
          env: { DB: { type: "d1", id: "test" }, PHOTOS: { type: "r2", name: "test" } },
        },
      },
    ],
  });
  env = { ...(await runtime.getBindings<Env & Record<string, unknown>>()), LOGIN: "off" };
  await migrate(env.DB);
}, 30_000);

afterAll(() => runtime?.dispose());

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM dives").run();
  await env.DB.prepare("DELETE FROM documents").run();
  await env.DB.prepare("DELETE FROM photos").run();
  await env.DB.prepare("DELETE FROM photo_use WHERE name != 'bytes'").run();
  await env.DB.prepare("UPDATE photo_use SET amount = 0").run();
});

const call = (method: string, path: string, body?: unknown) =>
  worker.fetch(
    new Request(`https://log.test${path}`, {
      method,
      ...(body !== undefined && {
        body: JSON.stringify(body),
        headers: { "Content-Type": "application/json" },
      }),
    }),
    env,
  );

/** A typed dive, as the form sends it. */
const typed = (fields: unknown) => ({ id: crypto.randomUUID(), version: 1, fields, sources: [] });
const create = async (fields: unknown) => {
  const dive = typed(fields);
  await call("POST", "/api/dives/add", { dives: [dive] });
  return dive;
};
const list = async () => (await (await call("GET", "/api/dives")).json()) as StoredDive[];
const add = async (...dives: SavedDive[]) =>
  (await call("POST", "/api/dives/add", { dives })).json();

const source = (id: string, key = id): SavedDive["sources"][number] => ({
  id,
  kind: "suunto",
  key,
  fields: { maxDepthMeters: 30.1 },
  files: { original: "H4sIAA==", series: "H4sI" },
});
const saved = (id: string, ...sources: SavedDive["sources"]): SavedDive => ({
  id,
  version: 1,
  fields: {},
  sources,
});
const withoutFiles = ({ files: _, ...rest }: SavedDive["sources"][number]) => rest;

describe("dive API", () => {
  it("saves and loads a dive with no details at all", async () => {
    const dive = await create({});
    expect(await list()).toEqual([dive]);
  });

  it("keeps zero and missing apart", async () => {
    await create({ minWaterTempCelsius: 0 });
    expect((await list())[0]?.fields).toEqual({ minWaterTempCelsius: 0 });
  });

  it("lists dives in the order they were added", async () => {
    const names = ["a", "b", "c", "d", "e", "f"];
    for (const siteName of names) await create({ siteName });
    expect((await list()).map(({ fields }) => fields.siteName)).toEqual(names);
  });

  it("replaces everything typed on update, so a cleared field is gone", async () => {
    const { id } = await create({ siteName: "Salt Pier", rating: 5 });
    const fields = { siteName: "Salt Pier", notes: "Turtles", cleared: ["maxDepthMeters"] };
    const response = await call("PUT", `/api/dives/${id}`, { version: 1, fields });
    expect(await response.json()).toEqual({ version: 2 });
    expect(await list()).toEqual([{ id, version: 2, fields, sources: [] }]);
  });

  it("refuses to save or delete over a newer version", async () => {
    const { id } = await create({});
    await call("PUT", `/api/dives/${id}`, { version: 1, fields: { notes: "first" } });
    const late = await call("PUT", `/api/dives/${id}`, { version: 1, fields: { notes: "late" } });
    expect(late.status).toBe(409);
    expect((await call("DELETE", `/api/dives/${id}`, { version: 1 })).status).toBe(409);
    expect((await list())[0]?.fields).toEqual({ notes: "first" });
  });

  it("adds a dive with its import, and hands back the files", async () => {
    const dive = saved("dive", source("one"));
    expect(await add(dive)).toEqual({ added: ["dive"] });
    expect(await list()).toEqual([{ ...dive, sources: [withoutFiles(source("one"))] }]);
    expect(await (await call("GET", "/api/sources/one")).json()).toEqual(source("one").files);
    expect((await call("GET", "/api/sources/other")).status).toBe(404);
  });

  it("puts what a file says now in place of an earlier import of it, and leaves what was typed", async () => {
    const typed = { notes: 'Mantas, "one"', tanks: [{}], tanksFrom: ["one"] };
    await add({ ...saved("dive", source("one", "old name")), fields: typed });
    await add(saved("other", source("two")));
    const now = {
      id: "newer",
      key: "new name",
      fields: { maxDepthMeters: 30.1, latitude: 0, longitude: 0 },
      files: { original: "abcdefgh".repeat(400_000) },
    };
    expect((await call("PUT", "/api/sources/one", now)).status).toBe(204);
    const { files, ...rest } = now;
    const [dive, other] = await list();
    expect(dive).toEqual({
      id: "dive",
      version: 2,
      fields: { ...typed, tanksFrom: ["newer"] },
      sources: [{ kind: "suunto", ...rest }],
    });
    expect(other?.version).toBe(1);
    expect(await (await call("GET", "/api/sources/newer")).json()).toEqual(files);
    // From a copy of the log that is out of date.
    expect((await call("PUT", "/api/sources/one", { ...now, id: "late" })).status).toBe(404);
    expect(await (await call("GET", "/api/sources/two")).json()).toEqual(source("two").files);
    const odd = { ...now, fields: { latitude: 100 } };
    expect((await call("PUT", "/api/sources/newer", odd)).status).toBe(400);
    // Never the name of another import. Nothing is lost by trying.
    expect((await call("PUT", "/api/sources/newer", { ...now, id: "third", key: "two" })).ok).toBe(
      false,
    );
    expect(await (await call("GET", "/api/sources/newer")).json()).toEqual(files);
  });

  it("updates dives at the same time that swapped their order in the file", async () => {
    const [first, second] = ["2020-05-01 10:00", "2020-05-01 10:00 again 2"];
    await add(saved("a", source("a1", first)), saved("b", source("b1", second)));
    const now = (id: string, key: string, maxDepthMeters: number) => ({
      id,
      key,
      fields: { maxDepthMeters },
      files: source("any").files,
    });
    const keys = async () => (await list()).map(({ sources }) => sources.map(({ key }) => key));

    expect((await call("PUT", "/api/sources/a1", now("a2", second, 10))).status).toBe(204);
    expect(await keys()).toEqual([[second], [first]]);
    expect((await call("PUT", "/api/sources/b1", now("b2", first, 20))).status).toBe(204);
    expect(await keys()).toEqual([[second], [first]]);
    expect((await list()).map(({ sources }) => sources[0]?.fields)).toEqual([
      { maxDepthMeters: 10 },
      { maxDepthMeters: 20 },
    ]);
    // A dive at another time keeps its key.
    await add(saved("c", source("c1", "2020-05-02 10:00")));
    expect((await call("PUT", "/api/sources/c1", now("c2", first, 5))).ok).toBe(false);
    expect(await keys()).toEqual([[second], [first], ["2020-05-02 10:00"]]);
  });

  it("puts a file together again that is too large for one row", async () => {
    const files = { original: "abcdefgh".repeat(400_000), series: "x".repeat(900_000) };
    expect(await add(saved("large", { ...source("large"), files }))).toEqual({ added: ["large"] });
    expect(await (await call("GET", "/api/sources/large")).json()).toEqual(files);
  });

  it("doesn't add the same import twice, even in one go or under another id", async () => {
    const same = [saved("a", source("1", "key")), saved("b", source("2", "key"))];
    expect(await add(...same)).toEqual({ added: ["a"] });
    expect(await add(saved("c", source("3", "key")))).toEqual({ added: [] });
    // The other app may use the same key for something else.
    expect(await add(saved("d", { ...source("4", "key"), kind: "ssi" }))).toEqual({ added: ["d"] });
    expect((await list()).map(({ id }) => id)).toEqual(["a", "d"]);
  });

  it("puts back dives from a backup, and leaves the ones that are here alone", async () => {
    const kept = await create({ notes: "newer" });
    const dives: SavedDive[] = [
      { ...saved(kept.id, source("late")), version: 7, fields: { notes: "older" } },
      { id: "back", version: 3, fields: { siteName: "Ñandú 🐠", cleared: ["notes"] }, sources: [] },
      saved("empty"),
    ];
    expect(await add(...dives)).toEqual({ added: ["back", "empty"] });
    expect(await add(...dives)).toEqual({ added: [] });
    expect(await list()).toEqual([kept, dives[1], dives[2]]);
    const update = { version: 3, fields: {} };
    expect((await call("PUT", "/api/dives/back", update)).status).toBe(200);
  });

  it("adds nothing if any of the dives is wrong", async () => {
    const wrong = { ...saved("b"), fields: { maxDepthMeters: -1 } };
    expect((await call("POST", "/api/dives/add", { dives: [saved("a"), wrong] })).status).toBe(400);
    const files = { original: "<script>" };
    const odd = saved("c", { ...source("c"), files });
    expect((await call("POST", "/api/dives/add", { dives: [odd] })).status).toBe(400);
    expect(await list()).toEqual([]);
  });

  it("deletes a dive with its imports and their files, and no others", async () => {
    await add(saved("gone", source("1")), saved("kept", source("2")));
    expect((await call("DELETE", "/api/dives/gone", { version: 1 })).status).toBe(204);
    expect((await list()).map(({ id }) => id)).toEqual(["kept"]);
    const { results } = await env.DB.prepare("SELECT DISTINCT source_id FROM source_files").all();
    expect(results).toEqual([{ source_id: "2" }]);
  });

  it("makes one dive of two and two of one, with their imports", async () => {
    await add(saved("a", source("1")), saved("b", { ...source("2"), kind: "ssi" }), saved("c"));
    const regroup = (body: Regroup) => call("POST", "/api/dives/regroup", body);
    const one: Regroup = {
      from: ["a", "b"].map((id) => ({ id, version: 1 })),
      to: [{ id: "a", fields: { notes: "both" }, sources: ["1", "2"] }],
    };
    expect(await (await regroup(one)).json()).toEqual({ version: 2 });
    expect((await list()).map(({ id, version, sources }) => [id, version, sources.length])).toEqual(
      [
        ["a", 2, 2],
        ["c", 1, 0],
      ],
    );
    // The files came along.
    expect((await call("GET", "/api/sources/2")).status).toBe(200);
    expect((await regroup(one)).status).toBe(409);

    // An older backup doesn't bring back a dive that is now part of another.
    const inside = { id: "old", fields: {}, sources: [], filled: [] };
    const part = { id: "b", fields: { combined: [inside] }, sources: ["2"], filled: [] };
    const fields = { notes: "both", combined: [part] };
    await call("PUT", "/api/dives/a", { version: 2, fields });
    await add(saved("b"), saved("old"));
    expect((await list()).map(({ id }) => id)).toEqual(["a", "c"]);

    const two: Regroup = {
      from: [{ id: "a", version: 3 }],
      to: [
        { id: "a", fields: {}, sources: ["1"] },
        { id: "b", fields: { rating: 3 }, sources: ["2"] },
      ],
    };
    expect(await (await regroup(two)).json()).toEqual({ version: 4 });
    const after = await list();
    expect(after.find(({ id }) => id === "a")?.sources.map(({ id }) => id)).toEqual(["1"]);
    expect(after.find(({ id }) => id === "b")).toMatchObject({ version: 4, fields: { rating: 3 } });
  });

  it("does nothing when a dive has changed or an import would be lost", async () => {
    await add(saved("a", source("1")), saved("b"), saved("c", source("3")));
    const before = await list();
    const [a, b] = ["a", "b"].map((id) => ({ id, version: 1 }));
    const to = [{ id: "a", fields: {}, sources: ["1"] }];
    for (const body of [
      { from: [a, { id: "b", version: 2 }], to },
      { from: [a, { id: "gone", version: 1 }], to },
      { from: [a, b], to: [{ id: "a", fields: {}, sources: [] }] },
      { from: [a, b], to: [{ id: "a", fields: {}, sources: ["1", "3"] }] },
    ]) {
      expect((await call("POST", "/api/dives/regroup", body)).status).toBe(409);
      expect(await list()).toEqual(before);
    }
    // Nor can a dive name more others than real ones have.
    const names = Array.from({ length: 101 }, (_, index) => `${index}`);
    const many = { from: [a], to: [{ id: "a", fields: { differentFrom: names }, sources: ["1"] }] };
    expect((await call("POST", "/api/dives/regroup", many)).status).toBe(400);
    // Nor can one dive be given twice, where the last would win.
    const twice = { from: [a], to: [...to, { id: "a", fields: {}, sources: [] }] };
    expect((await call("POST", "/api/dives/regroup", twice)).status).toBe(400);
    expect(await list()).toEqual(before);
    // Nor can it write over a dive that isn't part of it.
    const over = { from: [a], to: [...to, { id: "c", fields: { notes: "x" }, sources: [] }] };
    expect((await call("POST", "/api/dives/regroup", over)).status).toBe(409);
    expect(await list()).toEqual(before);
  });

  it("says when there is no such dive", async () => {
    expect((await call("PUT", "/api/dives/nope", { version: 1, fields: {} })).status).toBe(404);
    expect((await call("DELETE", "/api/dives/nope", { version: 1 })).status).toBe(404);
    expect((await call("GET", "/api/elsewhere")).status).toBe(404);
    expect((await call("PATCH", "/api/dives")).status).toBe(405);
  });

  it.each([
    ["an impossible value", { maxDepthMeters: -3 }],
    ["an unknown field", { maxDepthFeet: 60 }],
    ["its own id", { id: "mine" }],
    ["null", null],
  ])("refuses a dive with %s, and saves nothing", async (_, fields) => {
    const response = await call("POST", "/api/dives/add", { dives: [typed(fields)] });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: expect.any(String) });
    expect(await list()).toEqual([]);
  });

  it("refuses bodies that aren't JSON, aren't labelled JSON, or are too large", async () => {
    const post = (body: string, type: string) =>
      worker.fetch(
        new Request("https://log.test/api/dives/regroup", {
          method: "POST",
          body,
          headers: { "Content-Type": type },
        }),
        env,
      );
    expect((await post("{", "application/json")).status).toBe(400);
    expect((await post("{}", "text/plain")).status).toBe(415);
    const huge = JSON.stringify({ notes: "x".repeat(300_000) });
    expect((await post(huge, "application/json")).status).toBe(413);
    expect(await list()).toEqual([]);
  });
});

describe("the diver's own names for places", () => {
  const nobody = { places: [], dives: [] };
  const group = (id: string, name: string) => ({
    ...nobody,
    id,
    name,
    places: [{ name: "Unguja", country: "Tanzania" }],
    apart: nobody,
  });
  const read = async () => (await call("GET", "/api/places")).json();

  it("keeps them, and refuses a change made from an old copy", async () => {
    expect(await read()).toEqual({ version: 0, groups: [] });
    const first = await call("PUT", "/api/places", {
      version: 0,
      groups: [group("a", "Zanzibar")],
    });
    expect(await first.json()).toEqual({ version: 1 });
    expect(await read()).toEqual({ version: 1, groups: [group("a", "Zanzibar")] });

    for (const version of [0, 2]) {
      const old = await call("PUT", "/api/places", { version, groups: [] });
      expect(old.status).toBe(409);
    }
    const second = await call("PUT", "/api/places", { version: 1, groups: [group("a", "Spice")] });
    expect(await second.json()).toEqual({ version: 2 });
    expect(await read()).toEqual({ version: 2, groups: [group("a", "Spice")] });
  });

  it.each([
    ["no name", [group("a", " ")]],
    ["the same id twice", [group("a", "One"), group("a", "Two")]],
    ["something it doesn't know", [{ ...group("a", "One"), colour: "red" }]],
    ["too much", Array.from({ length: 3000 }, (_, index) => group(`g${index}`, "x".repeat(90)))],
  ])("refuses %s", async (_, groups) => {
    const { status } = await call("PUT", "/api/places", { version: 0, groups });
    expect([400, 413]).toContain(status);
  });

  it("only reads and replaces them", async () => {
    expect((await call("DELETE", "/api/places", {})).status).toBe(405);
  });
});

describe("training", () => {
  const read = async () => (await call("GET", "/api/training")).json();
  const deep = { id: "a", kind: "earned", name: "Deep Diver", date: "2019" };

  it("keeps it apart from the places, and refuses a change made from an old copy", async () => {
    expect(await read()).toEqual({ version: 0, entries: [] });
    const first = await call("PUT", "/api/training", { version: 0, entries: [deep] });
    expect(await first.json()).toEqual({ version: 1 });
    expect(await read()).toEqual({ version: 1, entries: [deep] });
    expect(await (await call("GET", "/api/places")).json()).toEqual({ version: 0, groups: [] });
    expect((await call("PUT", "/api/training", { version: 0, entries: [] })).status).toBe(409);
    expect(await read()).toEqual({ version: 1, entries: [deep] });
  });

  it.each([
    ["the same id twice", [deep, deep]],
    ["something it doesn't know", [{ ...deep, colour: "red" }]],
    ["a link that runs something", [{ ...deep, link: "javascript:alert(1)" }]],
    ["a day that doesn't exist", [{ ...deep, date: "2019-02-30" }]],
  ])("refuses %s", async (_, entries) => {
    expect((await call("PUT", "/api/training", { version: 0, entries })).status).toBe(400);
  });

  it("only reads and replaces it", async () => {
    expect((await call("DELETE", "/api/training", {})).status).toBe(405);
  });
});

describe("photos", () => {
  const jpeg = (text: string) =>
    new Uint8Array([0xff, 0xd8, 0xff, ...new TextEncoder().encode(text)]);
  const about = (id: string, dive: string): Photo => ({
    id,
    dive,
    width: 2048,
    height: 1365,
    takenAt: "2026-05-01T10:12:30",
  });
  const put = async (
    photo: Photo,
    {
      small = jpeg("small"),
      large = jpeg("large"),
      type = "application/octet-stream",
      to = env,
    } = {},
  ) =>
    worker.fetch(
      new Request(`https://log.test/api/photos/${photo.id}`, {
        method: "PUT",
        body: new Blob([photoHead(photo, small.length), small, large]),
        headers: { "Content-Type": type },
      }),
      to,
    );
  const photos = async () =>
    ((await (await call("GET", "/api/photos")).json()) as { photos: Photo[] }).photos;
  const bucket = () => env.PHOTOS as NonNullable<Env["PHOTOS"]>;
  const pictures = async () => (await bucket().list()).objects.map(({ key }) => key);
  const used = async () =>
    env.DB.prepare("SELECT amount FROM photo_use WHERE name = 'bytes'").first<number>("amount");
  const use = (name: string, amount: number) =>
    env.DB.prepare("INSERT OR REPLACE INTO photo_use VALUES (?, ?)").bind(name, amount).run();

  beforeEach(async () => {
    for (const key of await pictures()) await bucket().delete(key);
    await add(saved("reef"));
  });

  it("keeps both pictures and what is known of them", async () => {
    expect((await put(about("one", "reef"))).status).toBe(204);
    expect(await photos()).toEqual([about("one", "reef")]);
    expect(await used()).toBe(16);
    for (const size of ["small", "large"]) {
      const picture = await call("GET", `/api/photos/one/${size}`);
      expect(new Uint8Array(await picture.arrayBuffer())).toEqual(jpeg(size));
      expect(picture.headers.get("Content-Type")).toBe("image/jpeg");
      expect(picture.headers.get("Cache-Control")).toBe("no-store");
    }
  });

  it("keeps one without a time, and doesn't make one up", async () => {
    const { takenAt: _, ...photo } = about("one", "reef");
    await put(photo);
    expect(await photos()).toEqual([photo]);
  });

  it("can be sent again without storing it twice, but not for another dive", async () => {
    await add(saved("wall"));
    await put(about("one", "reef"));
    expect((await put(about("one", "reef"))).status).toBe(204);
    expect((await put(about("one", "wall"))).status).toBe(409);
    expect(await photos()).toHaveLength(1);
    expect(await used()).toBe(16);
  });

  it("can be given animals, and lose them again", async () => {
    const photo = about("one", "reef");
    await put(photo);
    const tag = (animals: unknown, id = "one") =>
      call("PUT", `/api/photos/${id}/animals`, { animals });
    expect((await tag(["Green turtle", 'A "crab"'])).status).toBe(204);
    expect(await photos()).toEqual([{ ...photo, animals: ["Green turtle", 'A "crab"'] }]);
    expect((await tag([])).status).toBe(204);
    expect(await photos()).toEqual([photo]);
    expect((await tag(["Crab"], "two")).status).toBe(404);
    expect((await tag([7])).status).toBe(400);
    expect((await tag([" "])).status).toBe(400);
    expect((await call("DELETE", "/api/photos/one/animals", {})).status).toBe(405);
    expect(await photos()).toEqual([photo]);
  });

  it("has one favourite for each animal", async () => {
    await put(about("one", "reef"));
    await put(about("two", "reef"));
    const set = async (id: string, animal: string, isFavourite = true) =>
      (await call("PUT", `/api/photos/${id}/favourite`, { animal, isFavourite })).status;
    const favourites = async () => (await photos()).map(({ favouriteOf }) => favouriteOf);
    expect(await set("one", "Green  turtle")).toBe(204);
    expect(await set("one", 'A "crab"')).toBe(204);
    expect(await set("one", 'A "crab"')).toBe(204);
    expect(await favourites()).toEqual([["green turtle", 'a "crab"'], undefined]);
    expect(await set("two", "green turtle")).toBe(204);
    expect(await favourites()).toEqual([['a "crab"'], ["green turtle"]]);
    expect(await set("three", "green turtle")).toBe(404);
    expect(await favourites()).toEqual([['a "crab"'], ["green turtle"]]);
    expect(await set("two", "green turtle", false)).toBe(204);
    expect(await set("one", 'a "crab"', false)).toBe(204);
    expect(await photos()).toEqual([about("one", "reef"), about("two", "reef")]);
    expect(await set("one", " ")).toBe(400);

    expect(await set("one", "green turtle")).toBe(204);
    await put({ ...about("back", "reef"), favouriteOf: ["green turtle", "ray"] });
    expect(await favourites()).toEqual([undefined, undefined, ["green turtle", "ray"]]);
    // From a page that doesn't know of that.
    expect(await set("one", "green turtle", false)).toBe(204);
    expect(await favourites()).toEqual([undefined, undefined, ["ray"]]);
  });

  it("keeps the animals of one that is put back", async () => {
    const photo = { ...about("one", "reef"), animals: ["Green turtle"] };
    await put(photo);
    expect(await photos()).toEqual([photo]);
  });

  it("can be deleted and added again", async () => {
    await put(about("one", "reef"));
    expect((await call("DELETE", "/api/photos/one", {})).status).toBe(204);
    expect((await call("DELETE", "/api/photos/one", {})).status).toBe(204);
    expect(await photos()).toEqual([]);
    expect(await pictures()).toEqual([]);
    expect(await used()).toBe(0);
    const picture = await call("GET", "/api/photos/one/small");
    expect(picture.status).toBe(404);
    // Or another website could tell by this whether it is there.
    expect(picture.headers.get("Cross-Origin-Resource-Policy")).toBe("same-origin");
    expect((await put(about("one", "reef"))).status).toBe(204);
    expect(await photos()).toHaveLength(1);
  });

  it("goes with its dive, also from a dive that is part of another", async () => {
    await add({
      ...saved("both"),
      fields: { combined: [{ id: "part", fields: {}, sources: [], filled: [] }] },
    });
    for (const [id, dive] of [
      ["one", "reef"],
      ["two", "both"],
      ["three", "part"],
    ] as const) {
      expect((await put(about(id, dive))).status).toBe(204);
    }
    // From an old copy, so nothing is deleted.
    expect((await call("DELETE", "/api/dives/both", { version: 7 })).status).toBe(409);
    expect(await photos()).toHaveLength(3);
    expect((await call("DELETE", "/api/dives/both", { version: 1 })).status).toBe(204);
    expect((await photos()).map(({ id }) => id)).toEqual(["one"]);
    expect(await pictures()).toHaveLength(2);
    expect(await used()).toBe(16);
  });

  it("stays when its dive is also part of another", async () => {
    await add({
      ...saved("both"),
      fields: { combined: [{ id: "reef", fields: {}, sources: [], filled: [] }] },
    });
    await put(about("one", "reef"));
    expect((await call("DELETE", "/api/dives/reef", { version: 1 })).status).toBe(204);
    expect(await photos()).toHaveLength(1);
    expect((await call("DELETE", "/api/dives/both", { version: 1 })).status).toBe(204);
    expect(await photos()).toEqual([]);
  });

  it("refuses more than is free, and too many in a day", async () => {
    await use("bytes", 9_000_000_000 - 15);
    expect((await put(about("one", "reef"))).status).toBe(507);
    await use("bytes", 9_000_000_000 - 16);
    expect((await put(about("one", "reef"))).status).toBe(204);
    await use("bytes", 0);
    await use(new Date().toISOString().slice(0, 10), 5000);
    expect((await put(about("two", "reef"))).status).toBe(429);
    expect(await pictures()).toHaveLength(2);
  });

  /** Storage that does something else at the moment a picture is written, once. */
  const during = (happens: () => Promise<unknown>) => {
    let isFirst = true;
    const put = async (...sent: Parameters<ReturnType<typeof bucket>["put"]>) => {
      if (isFirst) {
        isFirst = false;
        await happens();
      }
      return bucket().put(...sent);
    };
    const of = bucket();
    return {
      ...env,
      PHOTOS: { put, delete: of.delete.bind(of) } as unknown as ReturnType<typeof bucket>,
    };
  };

  it("leaves nothing behind when its dive is deleted while it is saved", async () => {
    const to = during(() => call("DELETE", "/api/dives/reef", { version: 1 }));
    expect((await put(about("one", "reef"), { to })).status).toBe(404);
    expect(await photos()).toEqual([]);
    expect(await pictures()).toEqual([]);
    expect((await call("GET", "/api/photos/one/large")).status).toBe(404);
    await call("DELETE", "/api/photos/one", {});
    expect(await used()).toBe(0);
  });

  it("is there once, with its pictures, when it is saved twice at a time", async () => {
    const to = during(() => put(about("one", "reef")));
    expect((await put(about("one", "reef"), { to })).status).toBe(204);
    expect(await photos()).toHaveLength(1);
    expect(await pictures()).toHaveLength(2);
    expect((await call("GET", "/api/photos/one/large")).status).toBe(200);
  });

  it("stays when an older one is still being cleared away", async () => {
    await put(about("one", "reef"));
    const of = bucket();
    const slow = {
      ...env,
      PHOTOS: {
        delete: async (keys: string[]) => {
          await of.delete(keys);
          expect((await put(about("one", "reef"))).status).toBe(204);
        },
      } as unknown as typeof of,
    };
    const answer = await worker.fetch(
      new Request("https://log.test/api/photos/one", {
        method: "DELETE",
        body: "{}",
        headers: { "Content-Type": "application/json" },
      }),
      slow,
    );
    expect(answer.status).toBe(204);
    expect(await photos()).toHaveLength(1);
    expect(await pictures()).toHaveLength(2);
    expect(await used()).toBe(16);
  });

  it("counts what failed halfway until it is cleared away", async () => {
    const refuse = () => Promise.reject(new Error("full"));
    const broken = {
      ...env,
      PHOTOS: { put: refuse, delete: refuse } as unknown as ReturnType<typeof bucket>,
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect((await put(about("one", "reef"), { to: broken })).status).toBe(500);
    expect(await photos()).toEqual([]);
    expect(await used()).toBe(16);
    expect((await put(about("one", "reef"))).status).toBe(204);
    expect(await used()).toBe(32);
    await env.DB.prepare("UPDATE photos SET gone = 1 WHERE gone IS NOT NULL").run();
    await call("DELETE", "/api/photos/none", {});
    expect(await used()).toBe(16);
  });

  it("refuses what isn't a photo of a dive", async () => {
    expect((await put(about("one", "nowhere"))).status).toBe(404);
    expect((await put(about("one", "reef"), { type: "text/plain" })).status).toBe(415);
    const page = new TextEncoder().encode("<script>");
    expect((await put(about("one", "reef"), { large: page })).status).toBe(400);
    expect((await put(about("one", "reef"), { small: page })).status).toBe(400);
    const huge = new Uint8Array(MOST_PHOTO_BYTES);
    expect((await put(about("one", "reef"), { large: huge })).status).toBe(413);
    expect(await pictures()).toEqual([]);
    expect(await used()).toBe(0);
  });

  it("says so where there is no storage", async () => {
    const { PHOTOS: _, ...without } = env;
    const answer = await worker.fetch(new Request("https://log.test/api/photos"), without);
    expect(await answer.json()).toEqual({ isOn: false, photos: [] });
    expect((await put(about("one", "reef"), { to: without })).status).toBe(503);
  });
});

describe("photos picked in Google Photos", () => {
  const client = { GOOGLE_CLIENT_ID: "an-id", GOOGLE_CLIENT_SECRET: "a-secret" };
  const post = (path: string, body: unknown, more: Partial<Env> = client) =>
    worker.fetch(
      new Request(`https://log.test/api/google-photos${path}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }),
      { ...env, ...more },
    );
  const ask = (url: string) => post("", { url, token: "the-key" });
  const answer = { code: "a-code", verifier: "v".repeat(43) };
  const google = vi.fn<typeof fetch>();
  beforeEach(() => vi.stubGlobal("fetch", google.mockReset()));
  afterEach(() => vi.unstubAllGlobals());

  it("are fetched with the key, and not kept by the browser", async () => {
    google.mockResolvedValue(new Response("a photo"));
    const answer = await ask("https://lh3.googleusercontent.com/one=d");
    expect(await answer.text()).toBe("a photo");
    expect(answer.headers.get("Content-Type")).toBe("application/octet-stream");
    expect(answer.headers.get("Cache-Control")).toBe("no-store");
    expect(google).toHaveBeenCalledWith("https://lh3.googleusercontent.com/one=d", {
      headers: { Authorization: "Bearer the-key" },
      redirect: "manual",
    });
  });

  it("come from nowhere else", async () => {
    expect((await ask("https://example.com/one=d")).status).toBe(400);
    expect(google).not.toHaveBeenCalled();
    google.mockResolvedValue(Response.redirect("https://example.com/", 302));
    expect((await ask("https://lh3.googleusercontent.com/one=d")).status).toBe(502);
    expect(google).toHaveBeenCalledTimes(1);
  });

  it("tell one that is missing from a key that has run out", async () => {
    for (const [status, ours] of [
      [404, 502],
      [500, 502],
      [401, 503],
      [429, 503],
    ] as const) {
      google.mockResolvedValue(new Response(null, { status }));
      expect((await ask("https://lh3.googleusercontent.com/one=d")).status).toBe(ours);
    }
  });

  it("are only offered where that was set up", async () => {
    const photos = async (more: Partial<Env>) =>
      (await worker.fetch(new Request("https://log.test/api/photos"), { ...env, ...more })).json();
    expect(await photos({})).not.toHaveProperty("google");
    expect(await photos({ GOOGLE_CLIENT_ID: "an-id" })).not.toHaveProperty("google");
    const said = await photos(client);
    expect(said).toMatchObject({ google: "an-id" });
    expect(JSON.stringify(said)).not.toContain("a-secret");
    expect((await post("/key", answer, {})).status).toBe(404);
    expect(google).not.toHaveBeenCalled();
  });

  it("need a key, for which Google gets the secret and our page", async () => {
    google.mockResolvedValue(
      Response.json({ access_token: "the-key", expires_in: 3599, scope: "photos" }),
    );
    expect(await (await post("/key", answer)).json()).toEqual({
      access_token: "the-key",
      expires_in: 3599,
    });
    const [address, init] = google.mock.calls[0] ?? [];
    expect(address).toBe("https://oauth2.googleapis.com/token");
    expect(Object.fromEntries(init?.body as URLSearchParams)).toEqual({
      client_id: "an-id",
      client_secret: "a-secret",
      code: "a-code",
      code_verifier: answer.verifier,
      grant_type: "authorization_code",
      redirect_uri: "https://log.test/google-photos",
    });
  });

  it("stay closed if Google gives no key", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    google.mockResolvedValue(Response.json({ error: "invalid_grant" }, { status: 400 }));
    expect((await post("/key", answer)).status).toBe(502);
  });
});
