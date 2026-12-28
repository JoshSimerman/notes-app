import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, rmSync } from "node:fs";
import { createBuilder, createServer, preview } from "vite";
import path from "node:path";

// With --built this serves the production build, which is the only one with a
// service worker, for the offline tests. The other tests use the dev server.
const built = process.argv.includes("--built");
const port = built ? 5175 : 5174;
const prefix = built ? "e2e-built-" : "e2e-dev-";

// Each browser run has its own D1 database, separate from personal local notes.
// Earlier runs' databases are discarded so they don't accumulate.
for (const entry of existsSync(".wrangler")
  ? readdirSync(".wrangler", { withFileTypes: true })
  : [])
  if (entry.isDirectory() && entry.name.startsWith(prefix))
    rmSync(path.join(".wrangler", entry.name), {
      recursive: true,
      force: true,
    });
process.env.KEEP_E2E_STATE = path.resolve(
  ".wrangler",
  `${prefix}${Date.now()}`,
);
const migration = spawnSync(
  process.execPath,
  [
    "node_modules/wrangler/bin/wrangler.js",
    "d1",
    "migrations",
    "apply",
    "DB",
    "--local",
    "--persist-to",
    process.env.KEEP_E2E_STATE,
  ],
  { stdio: "inherit" },
);
if (migration.status !== 0) process.exit(1);
const address = { host: "127.0.0.1", port, strictPort: true };
if (built) {
  await (await createBuilder()).buildApp();
  (await preview({ preview: address })).printUrls();
} else {
  const server = await createServer({ server: address });
  await server.listen();
  server.printUrls();
}
