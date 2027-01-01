import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { CLIENT_ID } from "../src/core/google-photos.ts";
import { findPhotoStorage } from "./photo-storage.ts";

// Puts Bottom Time on one's own Cloudflare account: see docs/deploying.md.

if (existsSync(".env.local")) process.loadEnvFile(".env.local");

/** What each looks like, because it is easy to copy the wrong thing. */
const NEEDED = {
  BOTTOM_TIME_DATABASE_ID: /^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/,
  LOGIN_TEAM: /^[a-z\d-]+$/,
  LOGIN_AUDIENCE: /^[\da-f]{64}$/,
};
const wrong = Object.entries(NEEDED).filter(
  ([name, looks]) => !looks.test(process.env[name] ?? ""),
);
if (wrong.length > 0) {
  const names = wrong.map(([name]) => name).join(", ");
  console.error(
    `Not deployed. Missing or not right: ${names}. See docs/deploying.md for where they go.`,
  );
  process.exit(1);
}

// The browser gets the ID, so it mustn't be mixed up with the secret.
const { GOOGLE_CLIENT_ID: googleId = "", GOOGLE_CLIENT_SECRET: googleSecret = "" } = process.env;
if ((googleId || googleSecret) && !(CLIENT_ID.test(googleId) && googleSecret)) {
  console.error(
    "Not deployed. GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET go together, and one is missing or not right. See docs/deploying.md.",
  );
  process.exit(1);
}

/** The build runs a lot of code by others, and has no use for the secrets. */
const withoutSecrets = () => ({
  ...process.env,
  // Empty and not left out, or `cloudflare.config.ts` would fill them in again from `.env.local`.
  CLOUDFLARE_API_TOKEN: "",
  GOOGLE_CLIENT_SECRET: "",
});

/**
 * Cloudflare's tool takes secrets only from a file. It is gone again when this ends, however it does. The ID goes the same
 * way, since the tool would print a setting in the log, which anyone can read on GitHub.
 */
function secretsFile(): string[] {
  if (!googleSecret) return [];
  const folder = mkdtempSync(join(tmpdir(), "bottom-time-"));
  process.on("exit", () => rmSync(folder, { recursive: true, force: true }));
  // Stopping the deploy stops the tool, and then `run` ends this in the usual way.
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, () => {});
  const file = join(folder, "secrets.json");
  writeFileSync(
    file,
    JSON.stringify({ GOOGLE_CLIENT_ID: googleId, GOOGLE_CLIENT_SECRET: googleSecret }),
    { mode: 0o600 },
  );
  return ["--secrets-file", file];
}

const run = (problem: string, ...args: string[]) => {
  const { status } = spawnSync("npx", ["cf", ...args], {
    // Never asks anything: "No" to updating the database would still end well, and the new version would
    // then go online without the tables it needs.
    stdio: ["ignore", "inherit", "inherit"],
    // On Windows, npx is a script that only a shell can start.
    shell: process.platform === "win32",
    env: args[0] === "build" ? withoutSecrets() : process.env,
  });
  if (status !== 0) {
    console.error(`\nStopped there. ${problem}`);
    process.exit(status ?? 1);
  }
};

const BEFORE = "The version that was online still is.";

const photos = findPhotoStorage((...args) => {
  const { status, stdout, stderr } = spawnSync("npx", ["cf", ...args], {
    stdio: ["ignore", "pipe", "pipe"],
    encoding: "utf8",
    shell: process.platform === "win32",
  });
  return { ok: status === 0, output: `${stdout}\n${stderr}` };
});
if (photos.kind === "unknown") {
  console.error(
    `Stopped: can't tell if there is storage for photos. Cloudflare says: "${photos.why}" ${BEFORE}`,
  );
  process.exit(1);
}
if (photos.kind === "off") {
  // On GitHub, a line that starts like this is shown on the page of the run.
  const start = process.env.GITHUB_ACTIONS ? "::warning::" : "";
  console.log(
    `${start}Without photos, because Cloudflare says: "${photos.why}" See docs/deploying.md.`,
  );
} else {
  console.log(photos.isNew ? "Made the storage for photos." : "The storage for photos is there.");
}
// `cloudflare.config.ts` reads it.
process.env.PHOTO_STORAGE = photos.kind === "ready" ? "on" : "";

// In this order nothing is touched before the build works, except for making the empty storage above, and the
// database is ready for the new version.
run(BEFORE, "build");
run(BEFORE, "d1", "migrations", "apply", process.env.BOTTOM_TIME_DATABASE_ID ?? "");
run(
  "The new version may be online or not: run this again.",
  "deploy",
  "--prebuilt",
  ...secretsFile(),
);
