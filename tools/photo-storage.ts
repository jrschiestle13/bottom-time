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
  message: string;
}

const refused = ({ status, message }: Problem): PhotoStorage => ({
  kind: status === 401 || status === 403 ? "off" : "unknown",
  why: message,
});

/** `cf` prints one line of JSON for what went wrong, possibly after other lines. */
function problemIn(output: string): Problem {
  for (const line of output.split("\n").reverse()) {
    if (!line.startsWith('{"error"')) continue;
    try {
      const { error } = JSON.parse(line);
      return { status: error.status, message: String(error.message) };
    } catch {
      break;
    }
  }
  return { status: undefined, message: "Cloudflare's answer could not be read." };
}
