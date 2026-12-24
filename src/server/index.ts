import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import { savedDiveSchema } from "../core/backup";
import { diveFieldsSchema, versionSchema } from "../core/dive";
import { createDive, deleteDive, getDive, listDives, restoreDives, updateDive } from "./dives";

export interface Env {
  DB: D1Database;
}

/** Far more than any typed dive needs. Imported files will have their own route and limit. */
const MAX_DIVE_BYTES = 256 * 1024;
/** A backup is sent back in pieces of about half this. */
const MAX_RESTORE_BYTES = 1024 * 1024;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function readBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBytes = MAX_DIVE_BYTES,
): Promise<T> {
  // Another website can't send this content type without the browser asking us first, and we never
  // agree. That stops it from changing dives through the owner's login.
  const type = request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase();
  if (type !== "application/json") throw new HttpError(415, "Send JSON.");

  if (Number(request.headers.get("Content-Length")) > maxBytes) {
    throw new HttpError(413, "That is too large to save.");
  }
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > maxBytes) {
    throw new HttpError(413, "That is too large to save.");
  }

  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new HttpError(400, "That is not valid JSON.");
  }
  const result = schema.safeParse(value);
  if (!result.success) throw new HttpError(400, z.prettifyError(result.error));
  return result.data;
}

const updateSchema = z.strictObject({ version: versionSchema, fields: diveFieldsSchema });
const restoreSchema = z.strictObject({ dives: z.array(savedDiveSchema) });
const deleteSchema = z.strictObject({ version: versionSchema });

async function missingOrChanged(db: D1Database, id: string): Promise<HttpError> {
  return (await getDive(db, id))
    ? new HttpError(
        409,
        "This dive was changed somewhere else, so this wasn't saved. Open it again to see it as it is now.",
      )
    : new HttpError(404, "There is no such dive.");
}

async function route(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);

  if (pathname === "/api/dives") {
    if (request.method === "GET") return json(await listDives(env.DB));
    if (request.method === "POST") {
      return json(await createDive(env.DB, await readBody(request, diveFieldsSchema)), 201);
    }
    throw new HttpError(405, "That can't be done here.");
  }

  if (pathname === "/api/restore") {
    if (request.method !== "POST") throw new HttpError(405, "That can't be done here.");
    const { dives } = await readBody(request, restoreSchema, MAX_RESTORE_BYTES);
    return json({ added: await restoreDives(env.DB, dives) });
  }

  const id = pathname.match(/^\/api\/dives\/([\w-]+)$/)?.[1];
  if (!id) throw new HttpError(404, "There is nothing here.");

  if (request.method === "GET") {
    const dive = await getDive(env.DB, id);
    if (!dive) throw new HttpError(404, "There is no such dive.");
    return json(dive);
  }
  if (request.method === "PUT") {
    const { version, fields } = await readBody(request, updateSchema);
    const dive = await updateDive(env.DB, id, version, fields);
    if (!dive) throw await missingOrChanged(env.DB, id);
    return json(dive);
  }
  if (request.method === "DELETE") {
    const { version } = await readBody(request, deleteSchema);
    if (!(await deleteDive(env.DB, id, version))) throw await missingOrChanged(env.DB, id);
    return new Response(null, { status: 204 });
  }
  throw new HttpError(405, "That can't be done here.");
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    try {
      return await route(request, env);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error(error);
      return json({ error: "Something went wrong on the server." }, 500);
    }
  },
};
