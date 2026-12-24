import { bindings, defineConfig } from "cf/config";

// Names the copy on this computer. It is not a real database, so nothing done here can reach one.
// The real id arrives with the deploy (issue #2). `db:migrate` in package.json uses it too.
const LOCAL_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

export default defineConfig({
  worker: {
    name: "bottom-time",
    compatibilityDate: "2026-12-01",
    entrypoint: "./src/server/index.ts",
    // No public address until the login is in front of it (issue #2).
    workersDev: false,
    previewUrls: false,
    assets: { notFoundHandling: "single-page-application", runWorkerFirst: ["/api/*"] },
    env: { DB: bindings.d1({ name: "bottom-time", id: LOCAL_DATABASE_ID }) },
  },
});
