import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { cloudflare } from "@cloudflare/vite-plugin";

// Builds /sw.js from src/sw.js plus the list of files the app needs to open
// offline. Any change to those files changes VERSION, which makes browsers
// install the new version.
function serviceWorker(): Plugin {
  return {
    name: "notes-service-worker",
    applyToEnvironment: (environment) => environment.name === "client",
    generateBundle(_options, bundle) {
      const source = readFileSync("src/sw.js", "utf8");
      const icons = readdirSync("public").sort();
      const assets = Object.keys(bundle)
        .filter((file) => file.startsWith("assets/"))
        .sort();
      const hash = createHash("sha256")
        .update(source)
        .update(readFileSync("index.html"))
        .update(assets.join());
      for (const icon of icons)
        hash.update(icon).update(readFileSync(`public/${icon}`));
      const version = hash.digest("hex").slice(0, 12);
      const files = ["/", ...[...assets, ...icons].map((file) => `/${file}`)];
      this.emitFile({
        type: "asset",
        fileName: "sw.js",
        source: `const VERSION = ${JSON.stringify(version)};\nconst FILES = ${JSON.stringify(files)};\n${source}`,
      });
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    serviceWorker(),
    cloudflare({
      configPath: process.env.NOTES_CONFIG ?? "wrangler.jsonc",
      viteEnvironment: { name: "worker" },
      persistState: process.env.KEEP_E2E_STATE
        ? { path: process.env.KEEP_E2E_STATE }
        : true,
      // Test servers run side by side, so they can't share a debugger port.
      inspectorPort: process.env.KEEP_E2E_STATE ? false : undefined,
    }),
  ],
});
