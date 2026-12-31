export const PHOTO_BUCKET = "bottom-time-photos";

/** Runs `cf` with these arguments, and gives what it printed. */
type Ask = (...args: string[]) => { ok: boolean; output: string };

export type PhotoStorage =
  | { kind: "ready"; isNew: boolean }
  /** This account has no R2, or doesn't let us use it. Everything but photos works without. */
  | { kind: "off"; why: string }
  /** Nobody knows. Going on could take photos offline that are there. */
  | { kind: "unknown"; why: string };

/** Looks for the storage for photos, and makes it if it isn't there yet. */
export function findPhotoStorage(ask: Ask): PhotoStorage {
  const found = ask("r2", "buckets", "get", PHOTO_BUCKET);
  if (found.ok) return { kind: "ready", isNew: false };
  const problem = problemIn(found.output);
  if (problem.status !== 404) return refused(problem);

  const made = ask("r2", "buckets", "create", "--name", PHOTO_BUCKET);
  return made.ok ? { kind: "ready", isNew: true } : refused(problemIn(made.output));
}

interface Problem {
  status: number | undefined;
  /** Whether Cloudflare's API said it, and not something in between, such as a page that blocks everyone for a while. */
  isFromApi?: boolean;
  message: string;
}

const refused = ({ status, isFromApi, message }: Problem): PhotoStorage => ({
  kind: isFromApi && (status === 401 || status === 403) ? "off" : "unknown",
  why: message,
});

/** `cf` prints one line of JSON for what went wrong, possibly after other lines. */
function problemIn(output: string): Problem {
  for (const line of output.split("\n").reverse()) {
    if (!line.startsWith('{"error"')) continue;
    try {
      const { error } = JSON.parse(line);
      return {
        status: error.status,
        // Only its own answers have numbers for what went wrong.
        isFromApi: Number.isInteger(error.errors?.[0]?.code),
        // On one line, because GitHub takes a line that starts with "::" for a command.
        message: String(error.message).replace(/\s+/g, " ").slice(0, 200),
      };
    } catch {
      break;
    }
  }
  return { status: undefined, message: "Cloudflare's answer could not be read." };
}
