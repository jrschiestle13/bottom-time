import { defineConfig } from "vitest/config";

// Separate from vite.config.ts so that tests don't start the Cloudflare plugin.
export default defineConfig({ test: { include: ["{src,fixtures,tools}/**/*.test.{ts,tsx}"] } });
