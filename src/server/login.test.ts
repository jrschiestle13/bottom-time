import { exportJWK, generateKeyPair, SignJWT } from "jose";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "./index";
import { isLoggedIn } from "./login";

const TEAM = "divers";
const ISSUER = `https://${TEAM}.cloudflareaccess.com`;
const ENV = { LOGIN_TEAM: TEAM, LOGIN_AUDIENCE: "this-deployment" };

type Key = Awaited<ReturnType<typeof generateKeyPair>>;
let access: Key;
let stranger: Key;
const asked: string[] = [];

beforeAll(async () => {
  access = await generateKeyPair("RS256");
  stranger = await generateKeyPair("RS256");
});

beforeEach(async () => {
  const jwk = { ...(await exportJWK(access.publicKey)), kid: "one", alg: "RS256", use: "sig" };
  vi.stubGlobal("fetch", async (address: string | URL) => {
    asked.push(String(address));
    return Response.json({ keys: [jwk] });
  });
  vi.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const token = ({
  key = access,
  issuer = ISSUER,
  audience = "this-deployment",
  expires = "1h",
} = {}) =>
  new SignJWT({ email: "diver@example.com" })
    .setProtectedHeader({ alg: "RS256", kid: "one" })
    .setIssuer(issuer)
    .setAudience([audience])
    .setIssuedAt()
    .setExpirationTime(expires)
    .sign(key.privateKey);

const request = (login?: string) =>
  new Request("https://bottom-time.divers.workers.dev/api/dives", {
    headers: login ? { "Cf-Access-Jwt-Assertion": login } : {},
  });

describe("the login", () => {
  it("lets in who Cloudflare Access let in", async () => {
    expect(await isLoggedIn(request(await token()), ENV)).toBe(true);
    expect(new Set(asked)).toEqual(new Set([`${ISSUER}/cdn-cgi/access/certs`]));
  });

  it("refuses everyone else", async () => {
    const refused = async (login: string | undefined, env: object = ENV) =>
      expect(await isLoggedIn(request(login), env)).toBe(false);
    await refused(undefined);
    await refused("nonsense");
    await refused(await token({ key: stranger }));
    await refused(await token({ audience: "another-app" }));
    await refused(await token({ issuer: "https://others.cloudflareaccess.com" }));
    await refused(await token({ expires: "-1h" }));
  });

  it("refuses everyone if the deployment has no login", async () => {
    const good = await token();
    expect(await isLoggedIn(request(good), {})).toBe(false);
    expect(await isLoggedIn(request(good), { LOGIN_TEAM: TEAM })).toBe(false);
    expect(await isLoggedIn(request(good), { LOGIN_AUDIENCE: "this-deployment" })).toBe(false);
    expect(await isLoggedIn(request(), { LOGIN: "" })).toBe(false);
  });

  it("comes before anything else the server does", async () => {
    // Any use of the database would fail.
    const env = { ...ENV } as unknown as Env;
    for (const [method, path] of [
      ["GET", "/api/dives"],
      ["POST", "/api/dives"],
      ["POST", "/api/dives/add"],
      ["POST", "/api/dives/regroup"],
      ["PUT", "/api/dives/one"],
      ["DELETE", "/api/dives/one"],
      ["GET", "/api/sources/one"],
      ["GET", "/api/anything"],
    ]) {
      const address = `https://bottom-time.divers.workers.dev${path}`;
      const response = await worker.fetch(new Request(address, { method: method ?? "" }), env);
      expect(response.status).toBe(403);
    }
  });
});
