import { afterEach, describe, expect, it, vi } from "vitest";

const SETTINGS = {
  BOTTOM_TIME_DATABASE_ID: "a-database",
  LOGIN_TEAM: "divers",
  LOGIN_AUDIENCE: "this-deployment",
};
const NOTHING = {
  BOTTOM_TIME_DATABASE_ID: "",
  LOGIN_TEAM: "",
  LOGIN_AUDIENCE: "",
  PHOTO_STORAGE: "",
  GOOGLE_CLIENT_ID: "",
};

/** What is built with these settings, also if this computer has a `.env.local`. */
async function workerFor(mode: string, settings: Partial<typeof NOTHING>) {
  for (const [name, value] of Object.entries({ ...NOTHING, ...settings })) vi.stubEnv(name, value);
  vi.resetModules();
  const { default: config } = await import("../cloudflare.config");
  if (typeof config !== "function") throw new Error("The config should depend on the mode.");
  const { worker } = await config({ mode, isPreview: false });
  return JSON.parse(JSON.stringify(worker));
}

afterEach(() => vi.unstubAllEnvs());

describe("what gets built", () => {
  it("is public with all settings, and checks the login", async () => {
    const worker = await workerFor("production", SETTINGS);
    expect(worker).toMatchObject({ workersDev: true, previewUrls: false });
    expect(worker.env.DB.id).toBe("a-database");
    expect(worker.env.LOGIN_TEAM.value).toBe("divers");
    expect(worker.env.LOGIN_AUDIENCE.value).toBe("this-deployment");
    expect(worker.env).not.toHaveProperty("LOGIN");
  });

  it("is not public and lets nobody in if a setting is missing", async () => {
    for (const name of Object.keys(SETTINGS)) {
      const worker = await workerFor("production", { ...SETTINGS, [name]: "" });
      expect(worker.workersDev).toBe(false);
      expect(Object.keys(worker.env)).toEqual(["DB", "PHOTOS"]);
      expect(worker.env.DB.id).toMatch(/^00000000-/);
    }
  });

  it("has storage for photos only where the deploy found it", async () => {
    expect((await workerFor("production", SETTINGS)).env).not.toHaveProperty("PHOTOS");
    const worker = await workerFor("production", { ...SETTINGS, PHOTO_STORAGE: "on" });
    expect(worker.env.PHOTOS).toEqual({ type: "r2", name: "bottom-time-photos" });
  });

  it("knows Google Photos only where that was set up", async () => {
    expect((await workerFor("production", SETTINGS)).env).not.toHaveProperty("GOOGLE_CLIENT_ID");
    const worker = await workerFor("production", { ...SETTINGS, GOOGLE_CLIENT_ID: "an-id" });
    expect(worker.env.GOOGLE_CLIENT_ID.value).toBe("an-id");
  });

  it("only has the login off on one's own computer, away from the real database", async () => {
    const worker = await workerFor("development", SETTINGS);
    expect(worker.workersDev).toBe(false);
    expect(worker.env.LOGIN.value).toBe("off");
    expect(worker.env.DB.id).toMatch(/^00000000-/);
  });
});
