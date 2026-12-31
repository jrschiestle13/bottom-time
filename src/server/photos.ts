import type { D1Database, D1PreparedStatement, R2Bucket } from "@cloudflare/workers-types";
import type { Photo, PhotoSize } from "../core/photos";

/** R2 is free up to 10 GB, and costs money beyond it without ever stopping by itself. */
const MOST_BYTES = 9_000_000_000;
/** Writing is free up to a million times a month. This leaves it far from that, whatever goes wrong. */
const MOST_A_DAY = 5000;
/** How long saving one may take. After that it has failed, and is cleared away. In seconds. */
const PATIENCE = 3600;

const now = () => Math.floor(Date.now() / 1000);
const keyOf = (stored: string, size: PhotoSize) => `${stored}/${size}`;
const keysOf = (stored: string) => [keyOf(stored, "small"), keyOf(stored, "large")];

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
  const there = await diveOf(db, id);
  if (there) return there === dive ? undefined : "elsewhere";
  await clearAway(db, bucket);

  const stored = crypto.randomUUID();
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
        `INSERT INTO photos (stored, id, dive_id, data, bytes, gone)
         SELECT ?1, ?2, ?3, ?4, ?5, ?6
         WHERE ${isDive("?3")}
           AND (SELECT amount FROM photo_use WHERE name = 'bytes') + ?5 <= ?7
           AND (SELECT amount FROM photo_use WHERE name = ?8) <= ?9`,
      )
      .bind(
        stored,
        id,
        dive,
        JSON.stringify(data),
        bytes,
        now() + PATIENCE,
        MOST_BYTES,
        day,
        MOST_A_DAY,
      ),
    db
      .prepare("UPDATE photo_use SET amount = amount + ? WHERE name = 'bytes' AND changes() > 0")
      .bind(bytes),
  ]);
  if (!added?.meta.changes) return whyNot(db, dive, bytes);

  const type = { httpMetadata: { contentType: "image/jpeg" } };
  // Both are waited for, because one that is still being written can't be cleared away.
  const written = await Promise.allSettled([
    bucket.put(keyOf(stored, "small"), small, type),
    bucket.put(keyOf(stored, "large"), large, type),
  ]);
  const failed = written.find((one) => one.status === "rejected");
  if (!failed) {
    // Its dive may have been deleted in the meantime, or the same photo saved by another try.
    const { meta } = await db
      .prepare(
        `UPDATE photos SET gone = NULL WHERE stored = ?1 AND ${isDive("dive_id")}
         AND NOT EXISTS (SELECT 1 FROM photos WHERE id = ?2 AND gone IS NULL)`,
      )
      .bind(stored, id)
      .run();
    if (meta.changes > 0) {
      const { favouriteOf = [] } = photo;
      // An animal has one favourite.
      if (favouriteOf.length > 0) {
        await db.batch([clearFavourites(db, id, favouriteOf), addFavourites(db, id, favouriteOf)]);
      }
      return undefined;
    }
  }
  // Here too, in case this took so long that it was cleared away before it was written.
  await bucket.delete(keysOf(stored));
  await db.prepare("UPDATE photos SET gone = 0 WHERE stored = ?").bind(stored).run();
  if (failed) throw failed.reason;
  const other = await diveOf(db, id);
  if (other === undefined) return "no such dive";
  return other === dive ? undefined : "elsewhere";
}

/** The dive that a photo in the log was added to. */
const diveOf = async (db: D1Database, id: string) =>
  (await db
    .prepare("SELECT dive_id FROM photos WHERE id = ? AND gone IS NULL")
    .bind(id)
    .first<string>("dive_id")) ?? undefined;

/** The ids of dives, and of those that are now part of them. */
export const idsIn = (dives: string) => `SELECT id FROM (${dives})
  UNION SELECT part.value FROM (${dives}), json_tree(data, '$.combined') AS part WHERE part.key = 'id'`;

/** Whether there is a dive with this id. Reads every dive only if it isn't one by itself, since a day's reading is limited. */
const isDive = (id: string) =>
  `(EXISTS (SELECT 1 FROM dives WHERE dives.id = ${id}) OR ${id} IN (${idsIn("SELECT * FROM dives")}))`;

async function whyNot(db: D1Database, dive: string, bytes: number): Promise<Refusal> {
  const found = await db
    .prepare(
      `SELECT ${isDive("?1")} AS dive,
         (SELECT amount FROM photo_use WHERE name = 'bytes') + ?2 > ?3 AS full`,
    )
    .bind(dive, bytes, MOST_BYTES)
    .first<{ dive: number; full: number }>();
  if (!found?.dive) return "no such dive";
  return found.full ? "full" : "too many today";
}

export async function getPicture(db: D1Database, bucket: R2Bucket, id: string, size: PhotoSize) {
  const stored = await db
    .prepare("SELECT stored FROM photos WHERE id = ? AND gone IS NULL")
    .bind(id)
    .first<string>("stored");
  return stored ? bucket.get(keyOf(stored, size)) : null;
}

/** Says which animals are in a photo, in place of what was said before. Returns false if there is no such photo. */
export async function setAnimals(db: D1Database, id: string, animals: string[]): Promise<boolean> {
  const { meta } = await db
    .prepare(
      `UPDATE photos SET data = CASE WHEN json_array_length(?2) = 0
         THEN json_remove(data, '$.animals') ELSE json_set(data, '$.animals', json(?2)) END
       WHERE id = ?1 AND gone IS NULL`,
    )
    .bind(id, JSON.stringify(animals))
    .run();
  return meta.changes > 0;
}

/** Takes these animals from the photos they have as their favourite, if the photo with this id is there. */
const clearFavourites = (db: D1Database, id: string, keys: string[]): D1PreparedStatement => {
  const others = `FROM json_each(data, '$.favouriteOf')
    WHERE value NOT IN (SELECT value FROM json_each(?2))`;
  return db
    .prepare(
      `UPDATE photos SET data = CASE WHEN EXISTS (SELECT 1 ${others})
         THEN json_set(data, '$.favouriteOf', json((SELECT json_group_array(value) ${others})))
         ELSE json_remove(data, '$.favouriteOf') END
       WHERE gone IS NULL
         AND EXISTS (SELECT 1 FROM photos WHERE id = ?1 AND gone IS NULL)
         AND EXISTS (SELECT 1 FROM json_each(data, '$.favouriteOf')
           WHERE value IN (SELECT value FROM json_each(?2)))`,
    )
    .bind(id, JSON.stringify(keys));
};

/** Makes a photo the favourite of these animals, after `clearFavourites`. */
const addFavourites = (db: D1Database, id: string, keys: string[]): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE photos SET data = json_set(data, '$.favouriteOf', json((
         SELECT json_group_array(value) FROM (
           SELECT value FROM json_each(data, '$.favouriteOf')
           UNION ALL SELECT value FROM json_each(?2)))))
       WHERE id = ?1 AND gone IS NULL`,
    )
    .bind(id, JSON.stringify(keys));

/**
 * Makes a photo the favourite of an animal in place of any other, or leaves the animal without one. Returns false if
 * there is no such photo.
 */
export async function setFavourite(
  db: D1Database,
  id: string,
  key: string,
  isFavourite: boolean,
): Promise<boolean> {
  await db.batch([
    clearFavourites(db, id, [key]),
    ...(isFavourite ? [addFavourites(db, id, [key])] : []),
  ]);
  return (await diveOf(db, id)) !== undefined;
}

/** Takes a photo out of the log. One that is gone already is fine. */
export async function deletePhoto(db: D1Database, id: string): Promise<void> {
  await db.prepare("UPDATE photos SET gone = 0 WHERE id = ? AND gone IS NULL").bind(id).run();
}

/**
 * Takes the photos of a dive out of the log, to be done together with deleting that version of it. Not those of a dive
 * that is also part of another, as can be after restoring an older backup.
 */
export const deletePhotosOf = (
  db: D1Database,
  dive: string,
  version: number,
): D1PreparedStatement =>
  db
    .prepare(
      `UPDATE photos SET gone = 0 WHERE gone IS NULL AND dive_id IN (
         ${idsIn("SELECT * FROM dives WHERE id = ?1 AND version = ?2")})
         AND dive_id NOT IN (${idsIn("SELECT * FROM dives WHERE id != ?1")})`,
    )
    .bind(dive, version);

/** R2 deletes at most 1,000 at a time, and each photo has two. */
const MOST_AT_ONCE = 500;

/** Deletes the pictures of photos that are no longer in the log, and only then forgets that they were there. */
export async function clearAway(db: D1Database, bucket: R2Bucket): Promise<void> {
  const { results } = await db
    .prepare("SELECT stored FROM photos WHERE gone < ? LIMIT ?")
    .bind(now(), MOST_AT_ONCE)
    .all<{ stored: string }>();
  if (results.length === 0) return;
  await bucket.delete(results.flatMap(({ stored }) => keysOf(stored)));
  const places = JSON.stringify(results.map(({ stored }) => stored));
  await db.batch([
    db
      .prepare(
        `UPDATE photo_use SET amount = amount - (SELECT coalesce(sum(bytes), 0) FROM photos
           WHERE stored IN (SELECT value FROM json_each(?))) WHERE name = 'bytes'`,
      )
      .bind(places),
    db.prepare("DELETE FROM photos WHERE stored IN (SELECT value FROM json_each(?))").bind(places),
  ]);
}
