import type { D1Database } from "@cloudflare/workers-types";
import type { SavedDive } from "../core/backup";
import type { Dive, DiveFields } from "../core/dive";

interface Row {
  id: string;
  version: number;
  data: string;
}

const COLUMNS = "id, version, data";

// Rows were checked against the schema when they were written, so they are not checked again here:
// one odd row must not hide the rest of the log.
const toDive = (row: Row): Dive => ({ ...JSON.parse(row.data), id: row.id, version: row.version });

/** Every dive, in the order they were added. */
export async function listDives(db: D1Database): Promise<Dive[]> {
  const { results } = await db.prepare(`SELECT ${COLUMNS} FROM dives ORDER BY rowid`).all<Row>();
  return results.map(toDive);
}

export async function getDive(db: D1Database, id: string): Promise<Dive | undefined> {
  const row = await db.prepare(`SELECT ${COLUMNS} FROM dives WHERE id = ?`).bind(id).first<Row>();
  return row ? toDive(row) : undefined;
}

export async function createDive(db: D1Database, fields: DiveFields): Promise<Dive> {
  const id = crypto.randomUUID();
  await db
    .prepare("INSERT INTO dives (id, data) VALUES (?, ?)")
    .bind(id, JSON.stringify(fields))
    .run();
  return { ...fields, id, version: 1 };
}

/** Replaces every field. Returns nothing if the dive is gone or has changed since `version`. */
export async function updateDive(
  db: D1Database,
  id: string,
  version: number,
  fields: DiveFields,
): Promise<Dive | undefined> {
  const { meta } = await db
    .prepare("UPDATE dives SET data = ?, version = version + 1 WHERE id = ? AND version = ?")
    .bind(JSON.stringify(fields), id, version)
    .run();
  return meta.changes ? { ...fields, id, version: version + 1 } : undefined;
}

/**
 * Puts back dives from a backup, with the ids and versions they had. A dive that is already here is
 * left alone, so this can be repeated and never overwrites anything. Returns how many were added.
 */
export async function restoreDives(db: D1Database, dives: SavedDive[]): Promise<number> {
  // One statement for all of them: the free plan allows few statements per request.
  const { meta } = await db
    .prepare(
      `INSERT INTO dives (id, version, data)
       SELECT value ->> 'id', value ->> 'version', value -> 'fields' FROM json_each(?) WHERE true
       ON CONFLICT (id) DO NOTHING`,
    )
    .bind(JSON.stringify(dives))
    .run();
  return meta.changes;
}

/** Deletes the dive and its sources. Returns false if it is gone or has changed since `version`. */
export async function deleteDive(db: D1Database, id: string, version: number): Promise<boolean> {
  const { meta } = await db
    .prepare("DELETE FROM dives WHERE id = ? AND version = ?")
    .bind(id, version)
    .run();
  return meta.changes > 0;
}
