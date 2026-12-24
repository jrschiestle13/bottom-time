// Saves your own SSI logbook to a file, for Bottom Time to import. See tools/README.md.
//
// It signs in the way the SSI app does, asks for your dives and the list of wildlife names, and writes
// the answers down as they came. It never changes anything at SSI. Your password is used for one
// request and is never saved or shown.
//
// How to ask was learned from https://github.com/gerardpuig/divessi-export (MIT).
import { writeFile } from "node:fs/promises";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";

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

/** Removes the password and sign-in token, in case SSI repeats them in an answer, such as in a link. */
function withoutSecrets<T>(
  answer: T,
  token: string,
  password: string,
): { answer: T; removed: number } {
  const secrets = [token, password];
  const inName = new RegExp(anyForm(password));
  // The longer first, in case it starts with the other.
  const longest = secrets.toSorted((a, b) => b.length - a.length);
  const forms = new RegExp(longest.map(anyForm).join("|"), "g");
  let removed = 0;
  const clean = (value: unknown): unknown => {
    if (typeof value === "string") {
      return value.replace(forms, () => {
        removed++;
        return "[removed]";
      });
    }
    if (typeof value === "number" && secrets.includes(String(value))) return clean(String(value));
    if (Array.isArray(value)) return value.map(clean);
    if (typeof value === "object" && value !== null) {
      return Object.fromEntries(
        Object.entries(value).map(([key, item]) => {
          // Without the names of its fields, the app would find empty dives in the file.
          if (inName.test(key)) {
            throw new ExportError(
              "Your SSI password is part of a word that SSI uses in its answer, so the file would be missing details. Nothing was saved. Change your password at SSI, then run this again.",
            );
          }
          return [clean(key), clean(item)];
        }),
      );
    }
    return value;
  };
  return { answer: clean(answer) as T, removed };
}

/** Matches a text as it is, and in a link, where any of its characters can be written as a code. */
function anyForm(text: string): string {
  return Array.from(text, (character) => {
    const codes = [...new TextEncoder().encode(character)]
      .map((byte) => `%${byte.toString(16).padStart(2, "0")}`)
      .join("")
      .replace(/[a-f]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);
    const plain = character.replace(/[\\^$.*+?()[\]{}|/-]/, "\\$&");
    // The code first: that of a percent sign starts with one.
    return `(?:${codes}|${plain}${character === " " ? "|\\+" : ""})`;
  }).join("");
}

export async function exportLogbook(
  email: string,
  password: string,
  request: typeof fetch = fetch,
): Promise<{ dives: number; removed: number; wildlife: boolean; content: string }> {
  if (!email || !password) throw new ExportError("An email and a password are both needed.");

  const { token } = await ask("authenticate", { l: email, p: password }, request);
  if (typeof token !== "string" || !token) {
    throw new ExportError("SSI didn't accept that email and password.");
  }
  const get_divelog = await ask("get_divelog", { token }, request);
  if (!Array.isArray(get_divelog.logbook_details)) {
    throw new ExportError("SSI's answer had no logbook in it. Its app may have changed.");
  }
  // Only the names of animals. Not worth losing the dives over.
  const get_wildlife_vars = await ask("get_wildlife_vars", { token }, request).catch(() => null);

  // Each apart, so that a password such as "log" can't change what they are called.
  const log = withoutSecrets(get_divelog, token, password);
  const animals = withoutSecrets(get_wildlife_vars, token, password);
  const saved = {
    format: "bottom-time-ssi-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    responses: { get_divelog: log.answer, get_wildlife_vars: animals.answer },
  };
  return {
    dives: get_divelog.logbook_details.length,
    removed: log.removed + animals.removed,
    wildlife: get_wildlife_vars !== null,
    content: `${JSON.stringify(saved, null, 1)}\n`,
  };
}

/** Asks for both in one go, so that a password pasted along with the email isn't shown either. */
async function askForLogin(): Promise<{ email: string; password: string }> {
  let hidden = false;
  const output = new Writable({
    write: (chunk, _encoding, done) => {
      if (!hidden) process.stdout.write(chunk);
      done();
    },
  });
  const terminal = createInterface({
    input: process.stdin,
    output,
    terminal: true,
    historySize: 0,
    prompt: "SSI email: ",
  });
  return new Promise((resolve, reject) => {
    const answers: string[] = [];
    terminal.on("line", (line) => {
      answers.push(line);
      const [email = "", password] = answers;
      if (password === undefined) {
        // From here on nothing typed is shown.
        hidden = true;
        process.stdout.write("SSI password (hidden while you type): ");
        return;
      }
      process.stdout.write("\n");
      resolve({ email: email.trim(), password });
      terminal.close();
    });
    // Ctrl+C and Ctrl+D. After an answer this no longer matters.
    terminal.on("close", () => reject(new ExportError("Stopped. Nothing was saved.")));
    terminal.prompt();
  });
}

async function main() {
  if (!process.stdin.isTTY) {
    throw new ExportError("Run this in a terminal, so that it can ask for your password.");
  }
  console.log(
    "This reads your SSI logbook and saves it to a file here. It changes nothing at SSI.",
  );
  console.log("SSI doesn't offer or support this, and its terms may not allow it.\n");
  const { email, password } = await askForLogin();
  console.log("Asking SSI...");
  const { dives, removed, wildlife, content } = await exportLogbook(email, password);

  const file = `ssi-export-${new Date().toISOString().replace(/[-:]|\.\d+Z/g, "")}.json`;
  try {
    // Only readable by you, and never written over an earlier export.
    await writeFile(file, content, { mode: 0o600, flag: "wx" });
  } catch {
    throw new ExportError(`Couldn't write ${file} in this folder.`);
  }
  console.log(`\nSaved to ${file}. Number of dives: ${dives}. Compare that with the SSI app.`);
  if (!wildlife) console.log("SSI didn't give the names of the wildlife, so those are missing.");
  if (removed > 0) {
    console.log(
      `Your password or sign-in code was in the answer, and now reads [removed] (${removed} times). If your password is an ordinary word or number, that can include words in your notes.`,
    );
  }
  console.log("It holds personal details. Don't put it anywhere public, such as a GitHub issue.");
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    // Never print an unexpected error itself: it could contain the address, and so the password.
    console.error(
      error instanceof ExportError ? `\n${error.message}` : "\nSomething unexpected went wrong.",
    );
    process.exitCode = 1;
  });
}
