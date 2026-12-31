import type { D1Database } from "@cloudflare/workers-types";

// What belongs to the whole log and not to one dive. Each is a list that is saved as a whole.

/** The diver's own names for places, and certifications with plans and goals. */
type Name = "places" | "training";

/** The list, as `key`, with its version, as JSON text. */
export async function getDocument(db: D1Database, name: Name, key: string): Promise<string> {
  const found = await db
    .prepare(
      `SELECT json_object('version', version, ?2, json(data)) AS document
       FROM documents WHERE name = ?1`,
    )
    .bind(name, key)
    .first<{ document: string }>();
  return found?.document ?? JSON.stringify({ version: 0, [key]: [] });
}

/** Replaces all of it. Returns false if it has changed since `version`. */
export async function setDocument(
  db: D1Database,
  name: Name,
  version: number,
  list: unknown[],
): Promise<boolean> {
  const { meta } = await db
    .prepare(
      version === 0
        ? `INSERT INTO documents (name, data, version) VALUES (?1, ?2, ?3 + 1)
           ON CONFLICT (name) DO NOTHING`
        : `UPDATE documents SET data = ?2, version = version + 1
           WHERE name = ?1 AND version = ?3`,
    )
    .bind(name, JSON.stringify(list), version)
    .run();
  return meta.changes > 0;
}
