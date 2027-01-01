import { z } from "zod";

// Google Photos lets another app have only the photos that someone picks in Google's own window (its Picker API). What
// its answers look like is from https://photospicker.googleapis.com/$discovery/rest?version=v1.

/** Leaves to pick photos, and to get those that were picked. Nothing else in the account. */
const PERMISSION = "https://www.googleapis.com/auth/photospicker.mediaitems.readonly";

export const PICKER_API = "https://photospicker.googleapis.com/v1";

/** What the setting must look like. It is no secret, unlike the "client secret" beside it at Google. */
export const CLIENT_ID = /^[\w-]+\.apps\.googleusercontent\.com$/;

/** The page that Google sends its answer to. It has to be known there: see docs/deploying.md. */
export const PICKING = "/google-photos";

/**
 * Where Google asks whether this app may. Its answer comes back to our page, and is only of use to whoever also has
 * what `challenge` was made from, and the secret on our server (OAuth's code flow with PKCE).
 */
export function askAt(client: string, page: string, state: string, challenge: string): string {
  const params = {
    client_id: client,
    redirect_uri: page,
    response_type: "code",
    code_challenge: challenge,
    code_challenge_method: "S256",
    scope: PERMISSION,
    state,
  };
  return `https://accounts.google.com/o/oauth2/v2/auth?${new URLSearchParams(params)}`;
}

/** What our browser sends to our server, to turn Google's answer into a key. */
export const answerSchema = z.strictObject({
  code: z.string().min(1).max(2000),
  verifier: z.string().regex(/^[\w-]{43,128}$/),
});
export type Answer = z.infer<typeof answerSchema>;

/** A key to what is picked, and for how many seconds it works. */
export const keySchema = z.object({ access_token: z.string().min(1), expires_in: z.number() });
export type Key = z.infer<typeof keySchema>;

/** Such as "3.5s". */
const durationSchema = z
  .string()
  .regex(/^\d+(\.\d+)?s$/)
  .transform((text) => Number.parseFloat(text));

/** One time of picking photos. */
export const sessionSchema = z.object({
  id: z.string().min(1),
  /** Google's window for it. */
  pickerUri: z.url({ protocol: /^https$/, hostname: /^photos\.google\.com$/ }).optional(),
  pollingConfig: z
    .object({ pollInterval: durationSchema.optional(), timeoutIn: durationSchema.optional() })
    .optional(),
  /** Whether the picking is done. */
  mediaItemsSet: z.boolean().optional(),
});
export type Session = z.infer<typeof sessionSchema>;

export const pickedSchema = z.object({
  mediaItems: z
    .array(
      z.object({
        /** Stays the same whenever it is picked again. */
        id: z.string().min(1),
        type: z.string().optional(),
        mediaFile: z.object({ baseUrl: z.string(), filename: z.string().optional() }),
      }),
    )
    .default([]),
  nextPageToken: z.string().optional(),
});
export type Picked = z.infer<typeof pickedSchema>["mediaItems"][number];

/**
 * As it was uploaded, except for where it was taken, or as a JPEG that every browser can open. That one doesn't have to
 * say when it was taken.
 */
export const FORMS = { original: "=d", jpeg: "=w2048-h2048" } as const;

/** Only where Google keeps photos: the key to them goes there too. */
export const pictureSchema = z.strictObject({
  url: z.url({ protocol: /^https$/, hostname: /^lh\d+\.googleusercontent\.com$/ }).max(5000),
  token: z.string().regex(/^[\w.~+/=-]{1,4000}$/),
});
