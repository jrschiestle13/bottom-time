// Fills an empty local copy of the app with the made-up logbook: `npm run dev`, then `npm run sample`.
import { logbook } from "./logbook.ts";
import { training } from "./training.ts";

// Written out on purpose, and not a setting: this must never be able to reach the live log.
const LOCAL_API = "http://localhost:5173/api/dives";
const LOCAL_TRAINING = "http://localhost:5173/api/training";

const existing = await fetch(LOCAL_API).catch(() => undefined);
if (!existing?.ok) {
  console.error("The app isn't running here. Start it with `npm run dev` first.");
  process.exit(1);
}
if (((await existing.json()) as unknown[]).length > 0) {
  console.error("There are already dives here, so nothing was added. To start again, stop the app");
  console.error("and delete the .cloudflare folder.");
  process.exit(1);
}
const dives = logbook.map(({ dive }) => ({
  id: crypto.randomUUID(),
  version: 1,
  fields: dive,
  sources: [],
}));
const response = await fetch(`${LOCAL_API}/add`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ dives }),
});
if (!response.ok) throw new Error(await response.text());
const { version, entries } = (await (await fetch(LOCAL_TRAINING)).json()) as {
  version: number;
  entries: unknown[];
};
if (entries.length === 0) {
  const saved = await fetch(LOCAL_TRAINING, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ version, entries: training }),
  });
  if (!saved.ok) throw new Error(await saved.text());
}
console.log(`Added ${logbook.length} made-up dives, with certifications and plans.`);
