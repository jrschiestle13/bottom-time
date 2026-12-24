import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), cloudflare()],
  // The map library is 1 MB, and only loaded by the page that shows it.
  build: { chunkSizeWarningLimit: 1100 },
});
