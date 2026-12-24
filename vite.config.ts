import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";
import { serviceWorker } from "./tools/service-worker.ts";

export default defineConfig({
  plugins: [react(), cloudflare(), serviceWorker()],
  // The map library is 1 MB, and only loaded by the page that shows it.
  build: { chunkSizeWarningLimit: 1100 },
});
