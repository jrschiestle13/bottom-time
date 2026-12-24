import type { ReadResult } from "./source";
import { isSsiExport, readSsi } from "./ssi";
import { readSuunto } from "./suunto";

const DAMAGED = "This file is damaged, or isn't one that can be imported.";
const NOT_SHARED = "An SSI export can't be shared. Choose it here instead.";
const UNKNOWN = "This isn't a dive from the Suunto app or an SSI export.";

/**
 * Reads a file from any app that dives can be imported from. A shared one may be from any website, so it has to be from
 * a watch: that is one dive, while a small SSI export can unfold into more than a browser can hold.
 */
export function readFile(content: string, isShared = false): ReadResult {
  try {
    const file: unknown = JSON.parse(content);
    if (isSsiExport(file)) return isShared ? { problem: NOT_SHARED } : readSsi(file);
    return readSuunto(file, content) ?? { problem: UNKNOWN };
  } catch {
    // Not JSON, or something so odd inside that it can't be read. One bad file mustn't stop the others.
    return { problem: DAMAGED };
  }
}
