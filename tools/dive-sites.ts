import { globSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type SiteRecord, tableOf } from "./dive-sites-table.ts";

// Makes data/dive-sites/sites.tsv from a copy of https://github.com/opendiving/opendiving-commons.

const [from] = process.argv.slice(2);
if (!from) {
  console.error("Usage: node tools/dive-sites.ts PATH_TO_OPENDIVING_COMMONS");
  process.exit(1);
}
const files = globSync("sites/**/*.geojson", { cwd: from }).sort();
const records = files.map((file): SiteRecord => JSON.parse(readFileSync(join(from, file), "utf8")));
const table = tableOf(records);
writeFileSync(new URL("../data/dive-sites/sites.tsv", import.meta.url), table);
console.log(`${table.trim().split("\n").length - 2} sites from ${files.length} records.`);
