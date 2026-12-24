import type { ReadResult } from "./source";
import { isSsiExport, readSsi } from "./ssi";
import { readSuunto } from "./suunto";

const DAMAGED = "This file is damaged, or isn't one that can be imported.";
const UNKNOWN = "This isn't a dive from the Suunto app or an SSI export.";

/** Reads a file from any app that dives can be imported from. */
export function readFile(content: string): ReadResult {
  try {
    const file: unknown = JSON.parse(content);
    if (isSsiExport(file)) return readSsi(file);
    return readSuunto(file, content) ?? { problem: UNKNOWN };
  } catch {
    // Not JSON, or something so odd inside that it can't be read. One bad file mustn't stop the others.
    return { problem: DAMAGED };
  }
}
