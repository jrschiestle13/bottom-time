import type { z } from "zod";
import type { pictureSchema } from "../core/google-photos";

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
  return answer.status === 200 ? answer.body : undefined;
}
