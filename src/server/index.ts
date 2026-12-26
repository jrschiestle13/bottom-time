import type { D1Database } from "@cloudflare/workers-types";
import { z } from "zod";
import { savedDiveSchema } from "../core/backup";
import { versionSchema } from "../core/dive";
import { regroupSchema } from "../core/match";
import { placeGroupsSchema } from "../core/place-groups";
import { sourceFilesSchema, sourceSchema, typedSchema } from "../core/source";
import {
  addDives,
  deleteDive,
  getSourceFiles,
  hasDive,
  listDives,
  regroupDives,
  replaceSource,
  updateDive,
} from "./dives";
import { isLoggedIn, type LoginEnv } from "./login";
import { getPlaces, setPlaces } from "./places";

export interface Env extends LoginEnv {
  DB: D1Database;
}

/** Far more than any typed dive needs. */
const MAX_DIVE_BYTES = 256 * 1024;
/** Room for one imported dive with both its files as long as they may be. A backup is sent back in pieces. */
const MAX_ADD_BYTES = 13_000_000;

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const json = (body: unknown, status = 200) => jsonText(JSON.stringify(body), status);

const jsonText = (body: string, status = 200) =>
  new Response(body, {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });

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

const updateSchema = z.strictObject({ version: versionSchema, fields: typedSchema });
const addSchema = z.strictObject({ dives: z.array(savedDiveSchema) });
const sourceUpdateSchema = sourceSchema.omit({ kind: true }).extend({ files: sourceFilesSchema });
const placesSchema = z.strictObject({
  version: z.number().int().min(0),
  groups: placeGroupsSchema,
});
const deleteSchema = z.strictObject({ version: versionSchema });

async function missingOrChanged(db: D1Database, id: string): Promise<HttpError> {
  return (await hasDive(db, id))
    ? new HttpError(
        409,
        "This dive was changed somewhere else, so this wasn't saved. Open it again to see it as it is now.",
      )
    : new HttpError(404, "There is no such dive.");
}

async function route(request: Request, env: Env): Promise<Response> {
  const { pathname } = new URL(request.url);

  if (pathname === "/api/dives") {
    if (request.method !== "GET") throw new HttpError(405, "That can't be done here.");
    return jsonText(await listDives(env.DB));
  }

  if (pathname === "/api/dives/add") {
    if (request.method !== "POST") throw new HttpError(405, "That can't be done here.");
    const { dives } = await readBody(request, addSchema, MAX_ADD_BYTES);
    return json({ added: await addDives(env.DB, dives) });
  }

  if (pathname === "/api/dives/regroup") {
    if (request.method !== "POST") throw new HttpError(405, "That can't be done here.");
    const version = await regroupDives(env.DB, await readBody(request, regroupSchema));
    if (version === undefined) {
      throw new HttpError(
        409,
        "One of these dives was changed somewhere else, so nothing was done.",
      );
    }
    return json({ version });
  }

  if (pathname === "/api/places") {
    if (request.method === "GET") return jsonText(await getPlaces(env.DB));
    if (request.method !== "PUT") throw new HttpError(405, "That can't be done here.");
    const { version, groups } = await readBody(request, placesSchema);
    if (!(await setPlaces(env.DB, version, groups))) {
      throw new HttpError(
        409,
        "The places were changed somewhere else, so this wasn't saved. Look at them again first.",
      );
    }
    return json({ version: version + 1 });
  }

  const sourceId = pathname.match(/^\/api\/sources\/([\w-]+)$/)?.[1];
  if (sourceId && request.method === "PUT") {
    const found = await readBody(request, sourceUpdateSchema, MAX_ADD_BYTES);
    if (!(await replaceSource(env.DB, sourceId, found))) {
      throw new HttpError(404, "There is no such import.");
    }
    return new Response(null, { status: 204 });
  }
  if (sourceId) {
    if (request.method !== "GET") throw new HttpError(405, "That can't be done here.");
    const files = await getSourceFiles(env.DB, sourceId);
    if (!files) throw new HttpError(404, "There is no such import.");
    return json(files);
  }

  const id = pathname.match(/^\/api\/dives\/([\w-]+)$/)?.[1];
  if (!id) throw new HttpError(404, "There is nothing here.");

  if (request.method === "PUT") {
    const { version, fields } = await readBody(request, updateSchema);
    if (!(await updateDive(env.DB, id, version, fields))) throw await missingOrChanged(env.DB, id);
    return json({ version: version + 1 });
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
      if (!(await isLoggedIn(request, env))) {
        throw new HttpError(403, "Not logged in.");
      }
      return await route(request, env);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message }, error.status);
      console.error(error);
      return json({ error: "Something went wrong on the server." }, 500);
    }
  },
};
