import { readdirSync, readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { serviceWorker } from "./service-worker";

it("keeps other websites from showing the app in a frame", () => {
  expect(readFileSync("public/_headers", "utf8")).toMatch(/^\/\*\n {2}X-Frame-Options: DENY$/m);
});

it("lists every file for the offline copy but those that Cloudflare doesn't serve", async () => {
  const emitted: Record<string, string> = {};
  const { generateBundle } = serviceWorker() as unknown as {
    generateBundle: { handler: (this: unknown, options: unknown, bundle: unknown) => unknown };
  };
  await generateBundle.handler.call(
    {
      emitFile: ({ fileName, source }: { fileName: string; source: string }) => {
        emitted[fileName] = source;
      },
    },
    {},
    { "index.html": { type: "asset", fileName: "index.html", source: "<head></head>" } },
  );
  const files = JSON.parse(emitted["sw.js"]?.match(/const FILES = (\[.*?\]);/)?.[1] ?? "[]");
  const others = readdirSync("public").filter((name) => !name.startsWith("_"));
  expect(files.toSorted()).toEqual(["/", ...others.map((name) => `/${name}`)].toSorted());
});
