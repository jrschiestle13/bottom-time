// Rewrites the files in this folder: `npm run fixtures`.
import { writeFileSync } from "node:fs";
import { buildFiles } from "./build.ts";
import { logbook } from "./logbook.ts";

for (const [path, content] of buildFiles(logbook)) {
  writeFileSync(new URL(path, import.meta.url), content);
  console.log(`fixtures/${path}`);
}
