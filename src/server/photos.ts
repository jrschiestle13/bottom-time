import type { D1Database, D1PreparedStatement, R2Bucket } from "@cloudflare/workers-types";
import type { Photo, PhotoSize } from "../core/photos";

/** R2 is free up to 10 GB, and costs money beyond it without ever stopping by itself. */
const MOST_BYTES = 9_000_000_000;
/** Writing is free up to a million times a month. This leaves it far from that, whatever goes wrong. */
const MOST_A_DAY = 5000;
/** How long saving one may take. After that it has failed, and is cleared away. In seconds. */
const PATIENCE = 3600;

const now = () => Math.floor(Date.now() / 1000);
const keyOf = (id: string, size: PhotoSize) => `${id}/${size}`;

/** Every photo in the log, in the order they were added, as the JSON text of a list. */
export async function listPhotos(db: D1Database): Promise<string> {
  const { results } = await db
    .prepare(
      `SELECT json_set(data, '$.id', id, '$.dive', dive_id) AS photo
       FROM photos WHERE gone IS NULL ORDER BY rowid`,
    )
    .all<{ photo: string }>();
  return `[${results.map(({ photo }) => photo).join(",")}]`;
}

export type Refusal = "no such dive" | "elsewhere" | "full" | "too many today";

/**
 * Saves a photo with its pictures, or says why not. One that is there already is left as it is, so this can be repeated.
 * Its row comes first and holds its space, so that nothing is ever stored that isn't counted.
 */
export async function addPhoto(
  db: D1Database,
  bucket: R2Bucket,
  { photo, small, large }: { photo: Photo; small: Uint8Array; large: Uint8Array },
): Promise<Refusal | undefined> {
  const { id, dive, ...data } = photo;
  const there = await db
    .prepare("SELECT dive_id AS dive, gone FROM photos WHERE id = ?")
    .bind(id)
    .first<{ dive: string; gone: number | null }>();
  if (there?.gone === null) return there.dive === dive ? undefined : "elsewhere";
  // An earlier try that failed, or one that was deleted.
  if (there) await db.prepare("UPDATE photos SET gone = 0 WHERE id = ?").bind(id).run();
  await clearAway(db, bucket);

  const bytes = small.length + large.length;
  const day = new Date().toISOString().slice(0, 10);
  const [, added] = await db.batch([
    db
      .prepare(
        `INSERT INTO photo_use (name, amount) VALUES (?, 1)
         ON CONFLICT (name) DO UPDATE SET amount = amount + 1`,
      )
      .bind(day),
    db
      .prepare(
        `INSERT INTO photos (id, dive_id, data, bytes, gone)
         SELECT ?1, ?2, ?3, ?4, ?5
         WHERE ?2 IN (${ALL_DIVES})
           AND (SELECT amount FROM photo_use WHERE name = 'bytes') + ?4 <= ?6
           AND (SELECT amount FROM photo_use WHERE name = ?7) <= ?8`,
      )
      .bind(id, dive, JSON.stringify(data), bytes, now() + PATIENCE, MOST_BYTES, day, MOST_A_DAY),
    db
      .prepare("UPDATE photo_use SET amount = amount + ? WHERE name = 'bytes' AND changes() > 0")
      .bind(bytes),
  ]);
  if (!added?.meta.changes) return whyNot(db, dive, bytes);

  const type = { httpMetadata: { contentType: "image/jpeg" } };
  try {
    await Promise.all([
      bucket.put(keyOf(id, "small"), small, type),
      bucket.put(keyOf(id, "large"), large, type),
    ]);
  } catch (error) {
    await db.prepare("UPDATE photos SET gone = 0 WHERE id = ?").bind(id).run();
    throw error;
  }
  const { meta } = await db
    .prepare("UPDATE photos SET gone = NULL WHERE id = ? AND gone > 0")
    .bind(id)
    .run();
  // Its dive was deleted in the meantime.
  return meta.changes > 0 ? undefined : "no such dive";
}

/** Also those that are now part of another dive. */
const ALL_DIVES = `SELECT id FROM dives UNION SELECT part.value
  FROM dives, json_tree(data, '$.combined') AS part WHERE part.key = 'id'`;

async function whyNot(db: D1Database, dive: string, bytes: number): Promise<Refusal> {
  const found = await db
    .prepare(
      `SELECT ?1 IN (${ALL_DIVES}) AS dive,
         (SELECT amount FROM photo_use WHERE name = 'bytes') + ?2 > ?3 AS full`,
    )
    .bind(dive, bytes, MOST_BYTES)
    .first<{ dive: number; full: number }>();
  if (!found?.dive) return "no such dive";
  return found.full ? "full" : "too many today";
}

export const getPicture = (bucket: R2Bucket, id: string, size: PhotoSize) =>
  bucket.get(keyOf(id, size));

/** Takes a photo out of the log. One that is gone already is fine. */
export async function deletePhoto(db: D1Database, id: string): Promise<void> {
  await db.prepare("UPDATE photos SET gone = 0 WHERE id = ?").bind(id).run();
}

/** Takes the photos of a dive out of the log, to be done together with deleting that version of it. */
export const deletePhotosOf = (
  db: D1Database,
  dive: string,
  version: number,
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE photos SET gone = 0 WHERE dive_id IN (
         SELECT id FROM dives WHERE id = ?1 AND version = ?2
         UNION SELECT part.value FROM dives, json_tree(data, '$.combined') AS part
         WHERE dives.id = ?1 AND version = ?2 AND part.key = 'id')`,
    )
    .bind(dive, version);

/** R2 deletes at most 1,000 at a time, and each photo has two. */
const MOST_AT_ONCE = 500;

/** Deletes the pictures of photos that are no longer in the log, and only then forgets that they were there. */
export async function clearAway(db: D1Database, bucket: R2Bucket): Promise<void> {
  const { results } = await db
    .prepare("SELECT id FROM photos WHERE gone < ? LIMIT ?")
    .bind(now(), MOST_AT_ONCE)
    .all<{ id: string }>();
  if (results.length === 0) return;
  await bucket.delete(results.flatMap(({ id }) => [keyOf(id, "small"), keyOf(id, "large")]));
  const ids = JSON.stringify(results.map(({ id }) => id));
  await db.batch([
    db
      .prepare(
        `UPDATE photo_use SET amount = amount - (SELECT coalesce(sum(bytes), 0) FROM photos
           WHERE id IN (SELECT value FROM json_each(?))) WHERE name = 'bytes'`,
      )
      .bind(ids),
    db.prepare("DELETE FROM photos WHERE id IN (SELECT value FROM json_each(?))").bind(ids),
  ]);
}
