import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { type Plugin, transformWithOxc } from "vite";

const SOURCE = "src/web/worker.ts";

/** The service worker as a script, for an app that consists of these files. */
export async function workerScript(files: string[], version: string): Promise<string> {
  const { code } = await transformWithOxc(readFileSync(SOURCE, "utf8"), SOURCE);
  // In a function, because a script's names would be shared with everything else.
  return `(() => {\nconst FILES = ${JSON.stringify(files)};\nconst VERSION = ${JSON.stringify(version)};\n${code}})();\n`;
}

/** Adds the service worker to a build, and the version for `version.ts`. Not in `npm run dev`, where it would show old code. */
export function serviceWorker(): Plugin {
  return {
    name: "service-worker",
    apply: "build",
    enforce: "post",
    applyToEnvironment: ({ name }) => name === "client",
    generateBundle: {
      // After the page itself is written.
      order: "post",
      async handler(_, bundle) {
        const hash = createHash("sha256").update(readFileSync(SOURCE));
        const built = Object.values(bundle).toSorted((a, b) => (a.fileName < b.fileName ? -1 : 1));
        for (const file of built) hash.update(file.type === "chunk" ? file.code : file.source);
        const others = readdirSync("public").toSorted();
        for (const name of others) hash.update(readFileSync(`public/${name}`));
        // Cloudflare reads `_headers` and doesn't serve it. One missing file would keep all from being kept.
        const served = others.filter((name) => name !== "_headers");
        const files = [...built.map(({ fileName }) => fileName), ...served].map((name) =>
          name === "index.html" ? "/" : `/${name}`,
        );
        const version = hash.digest("hex").slice(0, 16);
        const page = bundle["index.html"];
        if (page?.type !== "asset") throw new Error("The page is missing from the build.");
        const name = `<meta name="version" content="${version}" />`;
        page.source = String(page.source).replace("</head>", `  ${name}\n  </head>`);
        // Not among the files, so that it always comes from the network.
        this.emitFile({ type: "asset", fileName: "version.txt", source: version });
        const source = await workerScript(files, version);
        this.emitFile({ type: "asset", fileName: "sw.js", source });
      },
    },
  };
}
