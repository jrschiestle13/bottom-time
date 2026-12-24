import type { MadeUpDive } from "./logbook.ts";
import { ssiExport } from "./ssi.ts";
import { type Expected, runFile, suuntoFile } from "./suunto.ts";

/** Every generated file, by its path inside fixtures/. */
export function buildFiles(logbook: MadeUpDive[]): Map<string, string> {
  const files = new Map<string, string>();
  const expected: Expected[] = [];
  for (const made of logbook) {
    const suunto = suuntoFile(made);
    if (!suunto) continue;
    files.set(`suunto/${suunto.expected.file}`, suunto.content);
    expected.push(suunto.expected);
  }
  files.set("suunto/not-a-dive.json", runFile());
  files.set("suunto-expected.json", `${JSON.stringify(expected, null, 2)}\n`);
  files.set("ssi/export.json", ssiExport(logbook));
  return files;
}
