import { z } from "zod";
import { type Dive, diveFieldsSchema, versionSchema } from "./dive";
import { fieldsOf } from "./draft";

/** A dive with everything the database holds about it. The format is described in docs/data-model.md. */
export const savedDiveSchema = z.strictObject({
  id: z.string().regex(/^[\w-]{1,64}$/),
  version: versionSchema,
  fields: diveFieldsSchema,
});

export type SavedDive = z.infer<typeof savedDiveSchema>;

const FORMAT = "bottom-time-backup";

const backupSchema = z.object({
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
  if (version !== 1) {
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
