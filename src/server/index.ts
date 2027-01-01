import type { D1Database, R2Bucket } from "@cloudflare/workers-types";
import { z } from "zod";
import { animalKey } from "../core/animals";
import { savedDiveSchema } from "../core/backup";
import { versionSchema } from "../core/dive";
import { answerSchema, pictureSchema } from "../core/google-photos";
import { regroupSchema } from "../core/match";
import { animalNamesSchema, MOST_PHOTO_BYTES, type PhotoSize, readPhoto } from "../core/photos";
import { placeGroupsSchema } from "../core/place-groups";
import { sourceFilesSchema, sourceSchema, typedSchema } from "../core/source";
import { trainingSchema } from "../core/training";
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
import { getDocument, setDocument } from "./documents";
import { clientOf, type GoogleEnv, getKey, getPicked } from "./google-photos";
import { isLoggedIn, type LoginEnv } from "./login";
import {
  addPhoto,
  clearAway,
  deletePhoto,
  getPicture,
  listPhotos,
  type Refusal,
  setAnimals,
  setFavourite,
} from "./photos";

export interface Env extends LoginEnv, GoogleEnv {
  DB: D1Database;
  /** Not every account has it: see docs/architecture.md. */
  PHOTOS?: R2Bucket;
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
    headers: { "Content-Type": "application/json", ...PRIVATE },
  });

/** A borrowed computer keeps none of the log. No other website can find out whether a certain photo is here. */
const PRIVATE = { "Cache-Control": "no-store", "Cross-Origin-Resource-Policy": "same-origin" };

async function readBytes(request: Request, type: string, maxBytes: number): Promise<ArrayBuffer> {
  // Another website can't send these content types without the browser asking us first, and we never
  // agree. That stops it from changing the log through the owner's login.
  const given = request.headers.get("Content-Type")?.split(";")[0]?.trim().toLowerCase();
  if (given !== type) throw new HttpError(415, `Send ${type}.`);

  if (Number(request.headers.get("Content-Length")) > maxBytes) {
    throw new HttpError(413, "That is too large to save.");
  }
  const bytes = await request.arrayBuffer();
  if (bytes.byteLength > maxBytes) throw new HttpError(413, "That is too large to save.");
  return bytes;
}

async function readBody<T>(
  request: Request,
  schema: z.ZodType<T>,
  maxBytes = MAX_DIVE_BYTES,
): Promise<T> {
  const bytes = await readBytes(request, "application/json", maxBytes);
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
const trainingUpdateSchema = z.strictObject({
  version: z.number().int().min(0),
  entries: trainingSchema,
});
const animalsSchema = z.strictObject({ animals: animalNamesSchema });
const favouriteSchema = z.strictObject({
  animal: animalNamesSchema.element,
  isFavourite: z.boolean(),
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

const REFUSALS: Record<Refusal, [status: number, message: string]> = {
  "no such dive": [404, "There is no such dive."],
  elsewhere: [409, "This photo is on another dive already."],
  full: [507, "There is no room for more photos. Delete some first."],
  "too many today": [429, "That was the last photo for today. Add the rest tomorrow."],
};

async function routePhotos(request: Request, env: Env, path: string): Promise<Response> {
  const { DB, PHOTOS } = env;
  if (path === "") {
    if (request.method !== "GET") throw new HttpError(405, "That can't be done here.");
    const client = clientOf(env);
    const google = client ? `"google":${JSON.stringify(client.id)},` : "";
    return jsonText(`{"isOn":${PHOTOS !== undefined},${google}"photos":${await listPhotos(DB)}}`);
  }
  const [, id, part] = path.match(/^\/([\w-]{1,64})(?:\/(small|large|animals|favourite))?$/) ?? [];
  if (!id) throw new HttpError(404, "There is nothing here.");
  if (!PHOTOS) throw new HttpError(503, "This Bottom Time has no storage for photos.");

  if (part === "animals") {
    if (request.method !== "PUT") throw new HttpError(405, "That can't be done here.");
    const { animals } = await readBody(request, animalsSchema);
    if (!(await setAnimals(DB, id, animals))) throw new HttpError(404, "There is no such photo.");
    return new Response(null, { status: 204 });
  }
  if (part === "favourite") {
    if (request.method !== "PUT") throw new HttpError(405, "That can't be done here.");
    const { animal, isFavourite } = await readBody(request, favouriteSchema);
    if (!(await setFavourite(DB, id, animalKey(animal), isFavourite))) {
      throw new HttpError(404, "There is no such photo.");
    }
    return new Response(null, { status: 204 });
  }
  if (part) {
    if (request.method !== "GET") throw new HttpError(405, "That can't be done here.");
    const picture = await getPicture(DB, PHOTOS, id, part as PhotoSize);
    if (!picture) throw new HttpError(404, "There is no such photo.");
    return new Response(await picture.arrayBuffer(), {
      headers: {
        "Content-Type": "image/jpeg",
        "X-Content-Type-Options": "nosniff",
        ...PRIVATE,
      },
    });
  }
  if (request.method === "PUT") {
    const bytes = await readBytes(request, "application/octet-stream", MOST_PHOTO_BYTES);
    const sent = readPhoto(id, new Uint8Array(bytes));
    if (!sent) throw new HttpError(400, "That is not a photo.");
    const refusal = await addPhoto(DB, PHOTOS, sent);
    if (refusal) throw new HttpError(...REFUSALS[refusal]);
    return new Response(null, { status: 204 });
  }
  if (request.method === "DELETE") {
    await readBody(request, z.strictObject({}));
    await deletePhoto(DB, id);
    await tidy(env);
    return new Response(null, { status: 204 });
  }
  throw new HttpError(405, "That can't be done here.");
}

/** Clears away the pictures of what was just deleted. If that fails, the next time does it. */
async function tidy({ DB, PHOTOS }: Env) {
  if (PHOTOS) await clearAway(DB, PHOTOS).catch(console.error);
}

async function route(request: Request, env: Env): Promise<Response> {
  const { pathname, origin } = new URL(request.url);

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
    if (request.method === "GET") return jsonText(await getDocument(env.DB, "places", "groups"));
    if (request.method !== "PUT") throw new HttpError(405, "That can't be done here.");
    const { version, groups } = await readBody(request, placesSchema);
    if (!(await setDocument(env.DB, "places", version, groups))) {
      throw new HttpError(
        409,
        "The places were changed somewhere else, so this wasn't saved. Look at them again first.",
      );
    }
    return json({ version: version + 1 });
  }

  if (pathname === "/api/training") {
    if (request.method === "GET") return jsonText(await getDocument(env.DB, "training", "entries"));
    if (request.method !== "PUT") throw new HttpError(405, "That can't be done here.");
    const { version, entries } = await readBody(request, trainingUpdateSchema);
    if (!(await setDocument(env.DB, "training", version, entries))) {
      throw new HttpError(
        409,
        "Your training was changed somewhere else, so this wasn't saved. Look at it again first.",
      );
    }
    return json({ version: version + 1 });
  }

  if (/^\/api\/photos(\/|$)/.test(pathname)) {
    return routePhotos(request, env, pathname.slice("/api/photos".length));
  }

  if (/^\/api\/google-photos(\/key)?$/.test(pathname)) {
    const client = clientOf(env);
    if (!client) throw new HttpError(404, "There is nothing here.");
    if (request.method !== "POST") throw new HttpError(405, "That can't be done here.");
    if (pathname.endsWith("/key")) {
      const key = await getKey(client, await readBody(request, answerSchema), origin);
      if (!key) throw new HttpError(502, "Google Photos gave no access. Try again.");
      return json(key);
    }
    const picture = await getPicked(await readBody(request, pictureSchema));
    if (picture === "no more") {
      throw new HttpError(503, "Google Photos gives no more photos for now.");
    }
    if (picture === "not this one") {
      throw new HttpError(502, "Google Photos didn't give this photo.");
    }
    return new Response(picture, {
      headers: {
        "Content-Type": "application/octet-stream",
        "X-Content-Type-Options": "nosniff",
        ...PRIVATE,
      },
    });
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
    await tidy(env);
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
