import type { D1Database } from "@cloudflare/workers-types";
import type { PlaceGroup } from "../core/place-groups";

/** The diver's own names for places, with their version, as JSON text. */
export async function getPlaces(db: D1Database): Promise<string> {
  const found = await db
    .prepare(
      `SELECT json_object('version', version, 'groups', json(data)) AS places
       FROM documents WHERE name = 'places'`,
    )
    .first<{ places: string }>();
  return found?.places ?? JSON.stringify({ version: 0, groups: [] });
}

/** Replaces all of them. Returns false if they have changed since `version`. */
export async function setPlaces(
  db: D1Database,
  version: number,
  groups: PlaceGroup[],
): Promise<boolean> {
  const { meta } = await db
    .prepare(
      version === 0
        ? `INSERT INTO documents (name, data, version) VALUES ('places', ?1, ?2 + 1)
           ON CONFLICT (name) DO NOTHING`
        : `UPDATE documents SET data = ?1, version = version + 1
           WHERE name = 'places' AND version = ?2`,
    )
    .bind(JSON.stringify(groups), version)
    .run();
  return meta.changes > 0;
}
