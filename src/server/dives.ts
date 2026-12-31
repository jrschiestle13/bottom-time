import type { D1Database, D1PreparedStatement } from "@cloudflare/workers-types";
import type { SavedDive } from "../core/backup";
import type { Regroup } from "../core/match";
import { withoutCount } from "../core/reimport";
import {
  type Source,
  type SourceFiles,
  type SourceKind,
  sourceName,
  type Typed,
} from "../core/source";
import { deletePhotosOf } from "./photos";

/** Characters of a file in one row. D1 allows 2 MB in a row, and in a value sent with a statement. */
const PART = 900_000;

/**
 * Every dive with its imports, in the order they were added, as the JSON text of a list. The database puts
 * it together, because reading and writing it here for a long log would take more than a request's 10 ms.
 * Rows were checked when they were written, so they aren't checked again: one odd row must not hide the
 * rest of the log.
 */
export async function listDives(db: D1Database): Promise<string> {
  const { results } = await db
    .prepare(
      `SELECT json_object('id', id, 'version', version, 'fields', json(data), 'sources',
         (SELECT json_group_array(json_object('id', s.id, 'kind', kind, 'key', external_id,
            'fields', json(s.data)) ORDER BY s.rowid)
          FROM sources AS s WHERE s.dive_id = dives.id)) AS dive
       FROM dives ORDER BY rowid`,
    )
    .all<{ dive: string }>();
  return `[${results.map(({ dive }) => dive).join(",")}]`;
}

export async function hasDive(db: D1Database, id: string): Promise<boolean> {
  return (await db.prepare("SELECT 1 FROM dives WHERE id = ?").bind(id).first()) !== null;
}

/** Replaces everything typed. Returns false if the dive is gone or has changed since `version`. */
export async function updateDive(
  db: D1Database,
  id: string,
  version: number,
  fields: Typed,
): Promise<boolean> {
  const { meta } = await db
    .prepare("UPDATE dives SET data = ?, version = version + 1 WHERE id = ? AND version = ?")
    .bind(JSON.stringify(fields), id, version)
    .run();
  return meta.changes > 0;
}

/**
 * Adds whole dives with their imports, from the form, a backup or a watch. What is already here is left alone,
 * so this can be repeated and never overwrites anything: neither a dive with the same id, on its own or
 * combined with another, nor a dive whose imports are all in the log already. Returns the ids of those
 * that were added.
 */
export async function addDives(db: D1Database, dives: SavedDive[]): Promise<string[]> {
  const [ids, keys] = await db.batch<{ id: string } | { kind: SourceKind; key: string }>([
    db
      .prepare(
        // Also those that are now part of another dive.
        `SELECT value AS id FROM json_each(?1) WHERE value IN (SELECT id FROM dives
           UNION SELECT part.value FROM dives, json_tree(data, '$.combined') AS part
           WHERE part.key = 'id')`,
      )
      .bind(JSON.stringify(dives.map(({ id }) => id))),
    db
      .prepare(
        `SELECT kind, external_id AS key FROM sources
         WHERE external_id IN (SELECT value FROM json_each(?))`,
      )
      .bind(JSON.stringify(dives.flatMap(({ sources }) => sources.map(({ key }) => key)))),
  ]);
  const haveDives = new Set(((ids?.results ?? []) as { id: string }[]).map(({ id }) => id));
  const haveSources = new Set(
    ((keys?.results ?? []) as { kind: SourceKind; key: string }[]).map(sourceName),
  );

  const diveRows: { id: string; version: number; data: Typed }[] = [];
  const sourceRows: unknown[] = [];
  const parts: FilePart[] = [];
  for (const { id, version, fields, sources } of dives) {
    const missing = sources.filter((source) => !haveSources.has(sourceName(source)));
    if (haveDives.has(id) || (sources.length > 0 && missing.length === 0)) continue;
    haveDives.add(id);
    diveRows.push({ id, version, data: fields });
    for (const { files, ...source } of missing) {
      haveSources.add(sourceName(source));
      sourceRows.push({ ...source, dive_id: id });
      parts.push(...partsOf(source.id, files));
    }
  }
  if (diveRows.length === 0) return [];

  // Few statements with many rows each, because the free plan counts statements.
  const statements: D1PreparedStatement[] = [
    db
      .prepare(
        `INSERT INTO dives (id, version, data)
         SELECT value ->> 'id', value ->> 'version', value -> 'data' FROM json_each(?)`,
      )
      .bind(JSON.stringify(diveRows)),
    db
      .prepare(
        `INSERT INTO sources (id, dive_id, kind, external_id, data)
         SELECT value ->> 'id', value ->> 'dive_id', value ->> 'kind', value ->> 'key',
                value -> 'fields'
         FROM json_each(?)`,
      )
      .bind(JSON.stringify(sourceRows)),
    ...insertParts(db, parts),
  ];
  // All or nothing.
  await db.batch(statements);
  return diveRows.map(({ id }) => id);
}

interface FilePart {
  source_id: string;
  name: string;
  part: number;
  data: string;
}

const partsOf = (source_id: string, files: SourceFiles): FilePart[] =>
  Object.entries(files).flatMap(([name, data]) =>
    Array.from({ length: Math.ceil(data.length / PART) }, (_, part) => ({
      source_id,
      name,
      part,
      data: data.slice(part * PART, (part + 1) * PART),
    })),
  );

function insertParts(db: D1Database, parts: FilePart[]): D1PreparedStatement[] {
  const statements: D1PreparedStatement[] = [];
  for (let from = 0; from < parts.length; ) {
    let to = from;
    let size = 0;
    do size += parts[to++]?.data.length ?? 0;
    while (to < parts.length && size + (parts[to]?.data.length ?? 0) <= PART);
    statements.push(
      db
        .prepare(
          `INSERT INTO source_files (source_id, name, part, data)
           SELECT value ->> 'source_id', value ->> 'name', value ->> 'part', value ->> 'data'
           FROM json_each(?)`,
        )
        .bind(JSON.stringify(parts.slice(from, to))),
    );
    from = to;
  }
  return statements;
}

/**
 * Puts what a file says now in place of what an import of it said before, all or nothing. What was typed for
 * the dive isn't touched. It gets a new id, because devices keep the readings of the old one, and so that doing this
 * from an old copy of the log finds nothing. Returns false if there is no such import.
 *
 * Dives at the same time are told apart by their order in the file. If that changed, the import that has the key now
 * gets the old one of this import, or neither could ever be updated.
 */
export async function replaceSource(
  db: D1Database,
  id: string,
  now: Omit<Source, "kind"> & { files: SourceFiles },
): Promise<boolean> {
  const there = await db
    .prepare("SELECT kind, external_id AS key FROM sources WHERE id = ?")
    .bind(id)
    .first<{ kind: SourceKind; key: string }>();
  if (!there) return false;
  const isRenumbered = there.key !== now.key && withoutCount(there.key) === withoutCount(now.key);
  await db.batch([
    // So that an edit made from an old copy is refused.
    db
      .prepare(
        // What was typed can name its imports, always in a list. The end of the list or a comma after it tells an id
        // from the name of a field, and the quotes from what is in a text.
        `UPDATE dives SET version = version + 1,
           data = replace(replace(data, ?2 || ',', ?3 || ','), ?2 || ']', ?3 || ']')
         WHERE id = (SELECT dive_id FROM sources WHERE id = ?1)`,
      )
      .bind(id, JSON.stringify(id), JSON.stringify(now.id)),
    db.prepare("DELETE FROM source_files WHERE source_id = ?").bind(id),
    ...(isRenumbered
      ? [
          // Two can't have the same key, not even for a moment.
          db.prepare("UPDATE sources SET external_id = ? WHERE id = ?").bind(now.id, id),
          db
            .prepare("UPDATE sources SET external_id = ? WHERE kind = ? AND external_id = ?")
            .bind(there.key, there.kind, now.key),
        ]
      : []),
    db
      .prepare("UPDATE sources SET id = ?, external_id = ?, data = ? WHERE id = ?")
      .bind(now.id, now.key, JSON.stringify(now.fields), id),
    ...insertParts(db, partsOf(now.id, now.files)),
  ]);
  return true;
}

/**
 * Puts dives in place of others, moving their imports along, all or nothing. Returns their new version,
 * or undefined if one of the old ones is gone or has changed, if a new one would replace another dive, or
 * if an import would be lost or taken from another dive.
 */
export async function regroupDives(
  db: D1Database,
  { from, to }: Regroup,
): Promise<number | undefined> {
  const old = JSON.stringify(from);
  const { results } = await db
    .prepare(
      "SELECT id FROM sources WHERE dive_id IN (SELECT value ->> 'id' FROM json_each(?)) ORDER BY id",
    )
    .bind(old)
    .all<{ id: string }>();
  const given = to.flatMap(({ sources }) => sources).sort();
  if (JSON.stringify(results.map(({ id }) => id)) !== JSON.stringify(given)) return undefined;

  // Higher than any before, so that an old copy of a dive that comes back is still refused.
  const version = Math.max(...from.map((dive) => dive.version)) + 1;
  const moves = to.flatMap(({ id, sources }) => sources.map((source) => ({ source, dive: id })));
  const added = to.map(({ id }) => id).filter((id) => !from.some((dive) => dive.id === id));
  const gone = from.filter(({ id }) => !to.some((dive) => dive.id === id));
  try {
    await db.batch([
      // A batch has no "if". Text that isn't JSON makes this fail, and the whole batch with it.
      db
        .prepare(
          `SELECT json(CASE WHEN
             (SELECT count(*) FROM dives JOIN json_each(?1) ON dives.id = value ->> 'id'
              AND version = value ->> 'version') = ?2
             AND NOT EXISTS (SELECT 1 FROM dives JOIN json_each(?3) ON dives.id = value)
           THEN '0' ELSE 'changed' END)`,
        )
        .bind(old, from.length, JSON.stringify(added)),
      db
        .prepare(
          `INSERT INTO dives (id, version, data)
           SELECT value ->> 'id', ?1, value -> 'fields' FROM json_each(?2) WHERE true
           ON CONFLICT (id) DO UPDATE SET version = excluded.version, data = excluded.data`,
        )
        .bind(version, JSON.stringify(to)),
      db
        .prepare(
          `UPDATE sources SET dive_id = value ->> 'dive' FROM json_each(?)
           WHERE sources.id = value ->> 'source'`,
        )
        .bind(JSON.stringify(moves)),
      db
        .prepare("DELETE FROM dives WHERE id IN (SELECT value ->> 'id' FROM json_each(?))")
        .bind(JSON.stringify(gone)),
    ]);
    return version;
  } catch (error) {
    if (String(error).includes("malformed JSON")) return undefined;
    throw error;
  }
}

/** The larger parts of one import, or nothing if there is no such import. */
export async function getSourceFiles(
  db: D1Database,
  sourceId: string,
): Promise<SourceFiles | undefined> {
  const { results } = await db
    .prepare("SELECT name, data FROM source_files WHERE source_id = ? ORDER BY name, part")
    .bind(sourceId)
    .all<{ name: string; data: string }>();
  if (results.length === 0) return undefined;
  const files: Record<string, string> = {};
  for (const { name, data } of results) files[name] = (files[name] ?? "") + data;
  return files as SourceFiles;
}

/** Deletes the dive, its sources and its photos. Returns false if it is gone or has changed since `version`. */
export async function deleteDive(db: D1Database, id: string, version: number): Promise<boolean> {
  const [, deleted] = await db.batch([
    deletePhotosOf(db, id, version),
    db.prepare("DELETE FROM dives WHERE id = ? AND version = ?").bind(id, version),
  ]);
  return (deleted?.meta.changes ?? 0) > 0;
}
