import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";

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

/** The build runs a lot of code by others, and has no use for the key to the account. */
const { CLOUDFLARE_API_TOKEN: _, ...withoutToken } = process.env;

const run = (problem: string, ...args: string[]) => {
  const { status } = spawnSync("npx", ["cf", ...args], {
    // Never asks anything: "No" to updating the database would still end well, and the new version would
    // then go online without the tables it needs.
    stdio: ["ignore", "inherit", "inherit"],
    // On Windows, npx is a script that only a shell can start.
    shell: process.platform === "win32",
    env: args[0] === "build" ? withoutToken : process.env,
  });
  if (status !== 0) {
    console.error(`\nStopped there. ${problem}`);
    process.exit(status ?? 1);
  }
};

// In this order nothing is touched before the build works, and the database is ready for the new version.
const BEFORE = "The version that was online still is.";
run(BEFORE, "build");
run(BEFORE, "d1", "migrations", "apply", process.env.BOTTOM_TIME_DATABASE_ID ?? "");
run("The new version may be online or not: run this again.", "deploy", "--prebuilt");
