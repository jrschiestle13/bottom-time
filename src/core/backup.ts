import { z } from "zod";
import { versionSchema } from "./dive";
import { type PlaceGroup, placeGroupsSchema } from "./place-groups";
import { idSchema, shorterThan, sourceFilesSchema, sourceSchema, typedSchema } from "./source";
import { type TrainingEntry, trainingSchema } from "./training";

/** A dive with everything the database holds about it. The format is described in docs/data-model.md. */
export const savedDiveSchema = z.strictObject({
  id: idSchema,
  // Far under the limit for a saved dive, so that it can still be edited after restoring.
  version: versionSchema.max(1_000_000),
  // As much as can be typed: the server takes no larger request for one dive.
  fields: typedSchema.refine(...shorterThan(256 * 1024)),
  sources: z.array(sourceSchema.extend({ files: sourceFilesSchema })).max(5),
});

export type SavedDive = z.infer<typeof savedDiveSchema>;

const FORMAT = "bottom-time-backup";
/** 2 since `removedFromTanks`, 3 since safety stops, 4 since training, 5 since places with names of
 * the diver's own, 6 since certifications, plans and goals, 7 since a link to an album. Everything in the earlier ones still reads as it is. */
const VERSION = 7;

const backupSchema = z.strictObject({
  format: z.literal(FORMAT),
  version: z.literal([1, 2, 3, 4, 5, 6, VERSION]),
  exportedAt: z.string(),
  dives: z.array(savedDiveSchema),
  placeGroups: placeGroupsSchema.optional(),
  training: trainingSchema.optional(),
});

export function writeBackup(
  dives: SavedDive[],
  placeGroups: PlaceGroup[],
  training: TrainingEntry[],
  now: Date,
): string {
  const backup: z.infer<typeof backupSchema> = {
    format: FORMAT,
    version: VERSION,
    exportedAt: now.toISOString(),
    dives,
    placeGroups,
    training,
  };
  return `${JSON.stringify(backup, null, 1)}\n`;
}

export interface Backup {
  dives: SavedDive[];
  placeGroups: PlaceGroup[];
  training: TrainingEntry[];
}

/** Reads a backup, or says in words why it can't. Refuses the whole file if any of it is wrong. */
export function readBackup(text: string): Backup | { problem: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { problem: "That isn't a Bottom Time backup, or the file is damaged." };
  }
  const { format, version } = (value ?? {}) as { format?: unknown; version?: unknown };
  if (format !== FORMAT) return { problem: "That isn't a Bottom Time backup." };
  if (typeof version === "number" && version > VERSION) {
    return { problem: "That backup was made by a newer Bottom Time. Update this one first." };
  }
  let result: ReturnType<typeof backupSchema.safeParse>;
  try {
    result = backupSchema.safeParse(value);
  } catch {
    // Dives combined with each other thousands of levels deep, which only a made-up file has.
    return { problem: "The file is damaged. Nothing was restored." };
  }
  if (!result.success) {
    const where = result.error.issues[0]?.path;
    const dive = where?.[0] === "dives" && typeof where[1] === "number" ? where[1] + 1 : undefined;
    return {
      problem: `The file is damaged${dive ? `: dive ${dive} can't be read` : ""}. Nothing was restored.`,
    };
  }
  const { dives, placeGroups = [], training = [] } = result.data;
  return { dives, placeGroups, training };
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
