import { describe, expect, it } from "vitest";
import { findPhotoStorage, PHOTO_BUCKET } from "./photo-storage";

const error = (status: number | undefined, message: string, errors = [{ code: 10_000 }]) => ({
  ok: false,
  output: `\n${JSON.stringify({ error: { kind: "api", message, status, errors } })}\n`,
});
const ok = { ok: true, output: `{ "name": "${PHOTO_BUCKET}" }` };
const missing = error(404, "The specified bucket does not exist.");

/** What comes of these answers, and what was asked. */
function find(...answers: { ok: boolean; output: string }[]) {
  const asked: string[] = [];
  const result = findPhotoStorage((...args) => {
    asked.push(args.join(" "));
    const answer = answers.shift();
    if (!answer) throw new Error("Asked too often.");
    return answer;
  });
  return { result, asked };
}

describe("the storage for photos", () => {
  it("is used if it is there", () => {
    const { result, asked } = find(ok);
    expect(result).toEqual({ kind: "ready", isNew: false });
    expect(asked).toEqual([`r2 buckets get ${PHOTO_BUCKET}`]);
  });

  it("is made if it isn't", () => {
    const { result, asked } = find(missing, ok);
    expect(result).toEqual({ kind: "ready", isNew: true });
    expect(asked[1]).toBe(`r2 buckets create --name ${PHOTO_BUCKET}`);
  });

  it("is left out where R2 is off or not allowed", () => {
    const off = error(403, "Please enable R2 through the Cloudflare Dashboard.");
    const notAllowed = error(401, "Authentication error");
    expect(find(off).result).toEqual({
      kind: "off",
      why: "Please enable R2 through the Cloudflare Dashboard.",
    });
    expect(find(notAllowed).result.kind).toBe("off");
    // A token that may read but not write.
    expect(find(missing, notAllowed).result.kind).toBe("off");
  });

  it("says why on one line, since the log of a deploy obeys some lines", () => {
    const { result } = find(error(403, "No.\n::error::Not this"));
    expect(result).toEqual({ kind: "off", why: "No. ::error::Not this" });
  });

  it("is not taken for missing when something else went wrong", () => {
    expect(find(error(500, "Internal error")).result.kind).toBe("unknown");
    expect(find(error(undefined, "Request failed: fetch failed")).result.kind).toBe("unknown");
    expect(find(error(403, "<h1>Blocked</h1>", [])).result.kind).toBe("unknown");
    expect(find({ ok: false, output: "" }).result.kind).toBe("unknown");
    expect(find(missing, error(500, "Internal error")).result.kind).toBe("unknown");
  });
});
