import { readdirSync, readFileSync } from "node:fs";
import type { D1Database } from "@cloudflare/workers-types";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { SavedDive } from "../core/backup";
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
          env: { DB: { type: "d1", id: "test" } },
        },
      },
    ],
  });
  env = await runtime.getBindings<Env & Record<string, unknown>>();
  await migrate(env.DB);
}, 30_000);

afterAll(() => runtime?.dispose());

beforeEach(async () => {
  await env.DB.prepare("DELETE FROM dives").run();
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

const create = async (fields: unknown) =>
  (await (await call("POST", "/api/dives", fields)).json()) as StoredDive;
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
    expect(dive).toEqual({ id: expect.any(String), version: 1, fields: {}, sources: [] });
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
    const response = await call("POST", "/api/dives", fields);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({ error: expect.any(String) });
    expect(await list()).toEqual([]);
  });

  it("refuses bodies that aren't JSON, aren't labelled JSON, or are too large", async () => {
    const post = (body: string, type: string) =>
      worker.fetch(
        new Request("https://log.test/api/dives", {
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
