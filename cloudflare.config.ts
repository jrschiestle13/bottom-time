import { existsSync } from "node:fs";
import { bindings, defineConfig } from "cf/config";
import { PHOTO_BUCKET } from "./tools/photo-storage.ts";

// The copy on this computer. It is not a real database, so nothing done here can reach one.
// `db:migrate` in package.json uses it too.
const LOCAL_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

// Whose deployment this is comes from here or, in GitHub Actions, from the environment. Never from the
// repository: everyone who uses Bottom Time has a deployment of their own. See docs/deploying.md.
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const { BOTTOM_TIME_DATABASE_ID, LOGIN_TEAM, LOGIN_AUDIENCE, PHOTO_STORAGE, GOOGLE_CLIENT_ID } =
  process.env;

export default defineConfig(({ mode }) => {
  const isComplete = Boolean(BOTTOM_TIME_DATABASE_ID && LOGIN_TEAM && LOGIN_AUDIENCE);
  const isDeployment = mode === "production" && isComplete;
  return {
    worker: {
      name: "bottom-time",
      compatibilityDate: "2026-12-01",
      entrypoint: "./src/server/index.ts",
      // No public address without a login in front of it.
      workersDev: isDeployment,
      previewUrls: false,
      assets: { notFoundHandling: "single-page-application", runWorkerFirst: ["/api/*"] },
      env: {
        DB: bindings.d1({
          name: "bottom-time",
          id: isDeployment ? BOTTOM_TIME_DATABASE_ID : LOCAL_DATABASE_ID,
        }),
        // Not every account has it, and with storage that isn't there nothing could be put online.
        // `tools/deploy.ts` finds out.
        ...((!isDeployment || PHOTO_STORAGE === "on") && {
          PHOTOS: bindings.r2({ name: PHOTO_BUCKET }),
        }),
        // Only to choose from Google Photos, which not everyone sets up.
        ...(GOOGLE_CLIENT_ID && { GOOGLE_CLIENT_ID: bindings.text(GOOGLE_CLIENT_ID) }),
        // Without either of these, the server answers nobody.
        ...(isDeployment && {
          LOGIN_TEAM: bindings.text(LOGIN_TEAM ?? ""),
          LOGIN_AUDIENCE: bindings.text(LOGIN_AUDIENCE ?? ""),
        }),
        ...(mode === "development" && { LOGIN: bindings.text("off") }),
      },
    },
  };
});
