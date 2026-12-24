import { readdirSync, readFileSync } from "node:fs";
import type { D1Database } from "@cloudflare/workers-types";
import { Miniflare } from "miniflare";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Dive } from "../core/dive";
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
  (await (await call("POST", "/api/dives", fields)).json()) as Dive;

const addSource = (diveId: string, kind: string, externalId: string) =>
  env.DB.prepare(
    "INSERT INTO sources (id, dive_id, kind, external_id, data) VALUES (?, ?, ?, ?, '{}')",
  )
    .bind(crypto.randomUUID(), diveId, kind, externalId)
    .run();

describe("dive API", () => {
  it("saves and loads a dive with no details at all", async () => {
    const response = await call("POST", "/api/dives", {});
    expect(response.status).toBe(201);
    const dive = (await response.json()) as Dive;
    expect(dive).toEqual({ id: expect.any(String), version: 1 });
    expect(await (await call("GET", `/api/dives/${dive.id}`)).json()).toEqual(dive);
  });

  it("keeps zero and missing apart", async () => {
    const dive = await create({ siteName: "Silfra", minWaterTempCelsius: 0 });
    const saved = await (await call("GET", `/api/dives/${dive.id}`)).json();
    expect(saved).toEqual({ id: dive.id, version: 1, siteName: "Silfra", minWaterTempCelsius: 0 });
  });

  it("lists every dive", async () => {
    expect(await (await call("GET", "/api/dives")).json()).toEqual([]);
    const dives = [await create({ date: "2009" }), await create({ siteName: "Ñandú 🐠" })];
    const listed = (await (await call("GET", "/api/dives")).json()) as Dive[];
    expect(listed).toHaveLength(2);
    expect(listed).toEqual(expect.arrayContaining(dives));
  });

  it("lists dives in the order they were added", async () => {
    const names = ["a", "b", "c", "d", "e", "f"];
    for (const siteName of names) await call("POST", "/api/dives", { siteName });
    const listed = (await (await call("GET", "/api/dives")).json()) as Dive[];
    expect(listed.map(({ siteName }) => siteName)).toEqual(names);
  });

  it("replaces all fields on update, so a cleared one is gone", async () => {
    const dive = await create({ siteName: "Karpata", rating: 4 });
    const response = await call("PUT", `/api/dives/${dive.id}`, {
      version: 1,
      fields: { siteName: "Karpata" },
    });
    const expected = { id: dive.id, version: 2, siteName: "Karpata" };
    expect(await response.json()).toEqual(expected);
    expect(await (await call("GET", `/api/dives/${dive.id}`)).json()).toEqual(expected);
  });

  it("refuses to save or delete over a newer version", async () => {
    const { id } = await create({ notes: "first" });
    await call("PUT", `/api/dives/${id}`, { version: 1, fields: { notes: "phone" } });

    const late = await call("PUT", `/api/dives/${id}`, { version: 1, fields: { notes: "laptop" } });
    expect(late.status).toBe(409);
    expect((await call("DELETE", `/api/dives/${id}`, { version: 1 })).status).toBe(409);
    expect(await (await call("GET", `/api/dives/${id}`)).json()).toMatchObject({ notes: "phone" });
  });

  it("deletes a dive and the sources attached to it, and no others", async () => {
    const [gone, kept] = [await create({}), await create({})];
    for (const { id } of [gone, kept]) await addSource(id, "suunto", id);
    expect((await call("DELETE", `/api/dives/${gone.id}`, { version: 1 })).status).toBe(204);
    expect((await call("GET", `/api/dives/${gone.id}`)).status).toBe(404);
    const { results } = await env.DB.prepare("SELECT dive_id FROM sources").all();
    expect(results).toEqual([{ dive_id: kept.id }]);
  });

  it("can't hold the same import twice", async () => {
    const [one, two] = [await create({}), await create({})];
    await addSource(one.id, "suunto", "same");
    await expect(addSource(two.id, "suunto", "same")).rejects.toThrow("UNIQUE");
    await addSource(two.id, "ssi", "same");
  });

  it("puts back dives from a backup, and leaves the ones that are here alone", async () => {
    const kept = await create({ notes: "newer" });
    const dives = [
      { id: kept.id, version: 7, fields: { notes: "older" } },
      { id: "from-backup", version: 3, fields: { siteName: "Ñandú 🐠", minWaterTempCelsius: 0 } },
      { id: "empty", version: 1, fields: {} },
    ];
    expect(await (await call("POST", "/api/restore", { dives })).json()).toEqual({ added: 2 });
    expect(await (await call("POST", "/api/restore", { dives })).json()).toEqual({ added: 0 });
    expect(await (await call("GET", "/api/dives")).json()).toEqual([
      kept,
      { id: "from-backup", version: 3, siteName: "Ñandú 🐠", minWaterTempCelsius: 0 },
      { id: "empty", version: 1 },
    ]);
    const update = { version: 3, fields: {} };
    expect((await call("PUT", "/api/dives/from-backup", update)).status).toBe(200);
  });

  it("restores nothing if any dive in the backup is wrong", async () => {
    const dives = [
      { id: "a", version: 1, fields: {} },
      { id: "b", version: 1, fields: { maxDepthMeters: -1 } },
    ];
    expect((await call("POST", "/api/restore", { dives })).status).toBe(400);
    expect(await (await call("GET", "/api/dives")).json()).toEqual([]);
  });

  it("says when there is no such dive", async () => {
    expect((await call("GET", "/api/dives/nope")).status).toBe(404);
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
    expect(await (await call("GET", "/api/dives")).json()).toEqual([]);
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
    expect(await (await call("GET", "/api/dives")).json()).toEqual([]);
  });
});
