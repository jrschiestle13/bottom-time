import type { z } from "zod";
import {
  type Answer,
  type Key,
  keySchema,
  PICKING,
  type pictureSchema,
} from "../core/google-photos";

/** Optional: how Google knows this deployment. Without both, choosing from Google Photos isn't offered. */
export interface GoogleEnv {
  GOOGLE_CLIENT_ID?: string;
  GOOGLE_CLIENT_SECRET?: string;
}

export const clientOf = ({ GOOGLE_CLIENT_ID: id, GOOGLE_CLIENT_SECRET: secret }: GoogleEnv) =>
  id && secret ? { id, secret } : undefined;

/** Turns Google's answer into a key that works for about an hour. Nothing if Google refuses. Neither is kept. */
export async function getKey(
  { id, secret }: NonNullable<ReturnType<typeof clientOf>>,
  { code, verifier }: Answer,
  origin: string,
): Promise<Key | undefined> {
  const answer = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    body: new URLSearchParams({
      client_id: id,
      client_secret: secret,
      code,
      code_verifier: verifier,
      grant_type: "authorization_code",
      redirect_uri: origin + PICKING,
    }),
  });
  const said = await answer.json().catch(() => undefined);
  if (answer.ok) return keySchema.safeParse(said).data;
  // Such as "invalid_client". For whoever set this up, in the Worker's log.
  console.error("Google gave no key:", (said as { error?: unknown } | undefined)?.error);
  return undefined;
}

/** Google's answers that hold for the next photo too: the key or the address has run out, or that was too much at once. */
const NO_MORE = [401, 403, 429];

/**
 * Gets a photo that was picked in Google Photos. Google may not let a page of another website read it, so the browser
 * asks here. The key comes from there too, and isn't kept.
 */
export async function getPicked({ url, token }: z.infer<typeof pictureSchema>) {
  const answer = await fetch(url, {
    headers: { Authorization: `Bearer ${token}` },
    // The key mustn't go anywhere else.
    redirect: "manual",
  });
  if (answer.status === 200 && answer.body) return answer.body;
  return NO_MORE.includes(answer.status) ? "no more" : "not this one";
}
