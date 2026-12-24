import { createRemoteJWKSet, jwtVerify } from "jose";

/** Who may use this deployment, which is up to Cloudflare Access. The server only checks its word. */
export interface LoginEnv {
  /** The team name in `https://<team>.cloudflareaccess.com`. */
  LOGIN_TEAM?: string;
  /** The "Application Audience (AUD) Tag" of the login that protects this deployment. */
  LOGIN_AUDIENCE?: string;
  /** "off" on one's own computer, where there is no login. Never set by a build for deployment. */
  LOGIN?: string;
}

/** Kept between requests, since the keys rarely change. It asks again for a key that it doesn't know. */
const keysOf = new Map<string, ReturnType<typeof createRemoteJWKSet>>();

/**
 * Whether Cloudflare Access let this request through. Access normally stops everyone else before they get
 * here. This is for when it was never switched on, or was switched off by mistake.
 */
export async function isLoggedIn(request: Request, env: LoginEnv): Promise<boolean> {
  if (env.LOGIN === "off") return true;
  const { LOGIN_TEAM: team, LOGIN_AUDIENCE: audience } = env;
  const token = request.headers.get("Cf-Access-Jwt-Assertion");
  if (!team || !audience || !token) return false;

  const issuer = `https://${team}.cloudflareaccess.com`;
  const keys = keysOf.get(team) ?? createRemoteJWKSet(new URL(`${issuer}/cdn-cgi/access/certs`));
  keysOf.set(team, keys);
  try {
    await jwtVerify(token, keys, {
      issuer,
      audience,
      algorithms: ["RS256"],
      requiredClaims: ["exp"],
    });
    return true;
  } catch (error) {
    console.error("The login was refused:", error instanceof Error ? error.message : error);
    return false;
  }
}
