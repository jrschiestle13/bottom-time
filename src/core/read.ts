import type { ReadResult } from "./source";
import { isSsiExport, readSsi } from "./ssi";
import { readSuunto } from "./suunto";

/** Reads a file from any app that dives can be imported from. */
export function readFile(content: string): ReadResult {
  let file: unknown;
  try {
    file = JSON.parse(content);
  } catch {
    return { problem: "This file is damaged, or isn't one that can be imported." };
  }
  return isSsiExport(file) ? readSsi(file) : readSuunto(file, content);
}
