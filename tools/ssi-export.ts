// Saves your own SSI logbook to a file, for Bottom Time to import. See tools/README.md.
//
// It signs in the way the SSI app does, asks for your dives and the list of wildlife names, and writes
// the answers down as they came. It never changes anything at SSI. Your password is used for one
// request and is never saved or shown.
//
// How to ask was learned from https://github.com/gerardpuig/divessi-export (MIT).
import { writeFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { pathToFileURL } from "node:url";

const API = "https://api.divessi.com/app/a21.php";
// SSI answers only requests that look like its app's.
const APP = {
  ssiapp: "0815_ADR",
  version: "ADR_5.0.43-ssi",
  appVersion: "5.0.43-ssi",
  lang: "en",
  context: "s",
  device: "",
  deviceName: "",
  manufacturer: "",
  osVersion: "36",
  platform: "ADR",
  brand: "SSI",
};
const HEADERS = { Accept: "application/json", "User-Agent": "Dart/3.12 (dart:io)" };

/** A problem with a message that is safe to show. Any other error might quote the web address. */
export class ExportError extends Error {}

type Answer = Record<string, unknown>;

async function ask(
  what: "authenticate" | "get_divelog" | "get_wildlife_vars",
  secrets: Record<string, string>,
  request: typeof fetch,
): Promise<Answer> {
  // SSI expects the password in the address, so the address must never be shown, not even in an error.
  const address = `${API}?${new URLSearchParams({ ...APP, what, ...secrets })}`;
  let response: Response;
  let answer: unknown;
  try {
    response = await request(address, {
      headers: HEADERS,
      // Never pass the password on to wherever a redirect points.
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new ExportError("Couldn't reach SSI. Check your connection and try again.");
  }
  if (!response.ok) throw new ExportError(`SSI answered with error ${response.status}.`);
  try {
    answer = await response.json();
  } catch {
    throw new ExportError("SSI's answer wasn't in the expected form. Its app may have changed.");
  }
  if (typeof answer !== "object" || answer === null || Array.isArray(answer)) {
    throw new ExportError("SSI's answer wasn't in the expected form. Its app may have changed.");
  }
  const { authenticated, status } = answer as Answer;
  if (authenticated === false || String(status) === "401") {
    throw new ExportError(
      what === "authenticate"
        ? "SSI didn't accept that email and password."
        : "SSI signed us out part way. Try again.",
    );
  }
  return answer as Answer;
}

/** Removes the password and sign-in token, in case SSI repeats them in an answer. */
function withoutSecrets(value: unknown, secrets: string[]): unknown {
  if (typeof value === "string") {
    return secrets.reduce((text, secret) => text.replaceAll(secret, "[removed]"), value);
  }
  if (Array.isArray(value)) return value.map((item) => withoutSecrets(item, secrets));
  if (typeof value === "object" && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, withoutSecrets(item, secrets)]),
    );
  }
  return value;
}

export async function exportLogbook(
  email: string,
  password: string,
  request: typeof fetch = fetch,
): Promise<{ dives: number; content: string }> {
  if (!email || !password) throw new ExportError("An email and a password are both needed.");

  const { token } = await ask("authenticate", { l: email, p: password }, request);
  if (typeof token !== "string" || !token) {
    throw new ExportError("SSI didn't accept that email and password.");
  }
  const get_divelog = await ask("get_divelog", { token }, request);
  if (!Array.isArray(get_divelog.logbook_details)) {
    throw new ExportError("SSI's answer had no logbook in it. Its app may have changed.");
  }
  const get_wildlife_vars = await ask("get_wildlife_vars", { token }, request);

  const saved = {
    format: "bottom-time-ssi-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    responses: withoutSecrets({ get_divelog, get_wildlife_vars }, [token, password]),
  };
  return {
    dives: get_divelog.logbook_details.length,
    content: `${JSON.stringify(saved, null, 1)}\n`,
  };
}

async function question(prompt: string, hidden = false): Promise<string> {
  const silent = new Writable({ write: (_chunk, _encoding, done) => done() });
  process.stdout.write(prompt);
  const terminal = createInterface({
    input: process.stdin,
    output: hidden ? silent : process.stdout,
    terminal: true,
    historySize: 0,
  });
  terminal.on("SIGINT", () => {
    process.stdout.write("\nStopped. Nothing was saved.\n");
    process.exit(1);
  });
  // readline redraws its own prompt, so it has to be told what is there.
  const answer = await terminal.question(hidden ? "" : `\r${prompt}`);
  terminal.close();
  if (hidden) process.stdout.write("\n");
  return answer;
}

async function main() {
  if (!process.stdin.isTTY) {
    throw new ExportError("Run this in a terminal, so that it can ask for your password.");
  }
  console.log(
    "This reads your SSI logbook and saves it to a file here. It changes nothing at SSI.",
  );
  console.log("SSI doesn't offer or support this, and its terms may not allow it.\n");
  const email = (await question("SSI email: ")).trim();
  const password = await question("SSI password (hidden while you type): ", true);
  console.log("Asking SSI...");
  const { dives, content } = await exportLogbook(email, password);

  const file = `ssi-export-${new Date().toISOString().replace(/[-:]|\.\d+Z/g, "")}.json`;
  try {
    // Only readable by you, and never written over an earlier export.
    await writeFile(file, content, { mode: 0o600, flag: "wx" });
  } catch {
    throw new ExportError(`Couldn't write ${file} in this folder.`);
  }
  console.log(`\nSaved ${dives} dives to ${file}.`);
  console.log("It holds personal details. Don't put it anywhere public, such as a GitHub issue.");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    // Never print an unexpected error itself: it could contain the address, and so the password.
    console.error(
      error instanceof ExportError ? `\n${error.message}` : "\nSomething unexpected went wrong.",
    );
    process.exitCode = 1;
  });
}
