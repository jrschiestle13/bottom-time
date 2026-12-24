import { z } from "zod";
import { type Dive, diveFieldsSchema, versionSchema } from "./dive";
import { fieldsOf } from "./draft";

/** A dive with everything the database holds about it. The format is described in docs/data-model.md. */
export const savedDiveSchema = z.strictObject({
  // "new" is the address of the page that adds a dive.
  id: z.string().regex(/^(?!new$)[\w-]{1,64}$/),
  // Far under the limit for a saved dive, so that it can still be edited after restoring.
  version: versionSchema.max(1_000_000),
  fields: diveFieldsSchema,
});

export type SavedDive = z.infer<typeof savedDiveSchema>;

const FORMAT = "bottom-time-backup";

const backupSchema = z.strictObject({
  format: z.literal(FORMAT),
  version: z.literal(1),
  exportedAt: z.string(),
  dives: z.array(savedDiveSchema),
});

export function writeBackup(dives: Dive[], now: Date): string {
  const backup: z.infer<typeof backupSchema> = {
    format: FORMAT,
    version: 1,
    exportedAt: now.toISOString(),
    dives: dives.map((dive) => ({
      id: dive.id,
      version: dive.version,
      fields: fieldsOf(dive),
    })),
  };
  return `${JSON.stringify(backup, null, 1)}\n`;
}

/** Reads a backup, or says in words why it can't. Refuses the whole file if any of it is wrong. */
export function readBackup(text: string): { dives: SavedDive[] } | { problem: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { problem: "That isn't a Bottom Time backup, or the file is damaged." };
  }
  const { format, version } = (value ?? {}) as { format?: unknown; version?: unknown };
  if (format !== FORMAT) return { problem: "That isn't a Bottom Time backup." };
  if (typeof version === "number" && version > 1) {
    return { problem: "That backup was made by a newer Bottom Time. Update this one first." };
  }
  const result = backupSchema.safeParse(value);
  if (!result.success) {
    const where = result.error.issues[0]?.path;
    const dive = where?.[0] === "dives" && typeof where[1] === "number" ? where[1] + 1 : undefined;
    return {
      problem: `The file is damaged${dive ? `: dive ${dive} can't be read` : ""}. Nothing was restored.`,
    };
  }
  return { dives: result.data.dives };
}

/**
 * Characters to send at a time. The free plan gives a request 10 ms, and checking dives takes most of it:
 * about 100 small ones on a slow start.
 */
const PIECE = 20_000;

/** Groups dives so that restoring many doesn't take the server too long. A very long one goes alone. */
export function inPieces(dives: SavedDive[]): SavedDive[][] {
  const pieces: SavedDive[][] = [];
  let room = 0;
  for (const dive of dives) {
    const { length } = JSON.stringify(dive);
    if (length > room) {
      pieces.push([]);
      room = PIECE;
    }
    pieces.at(-1)?.push(dive);
    room -= length;
  }
  return pieces;
}
