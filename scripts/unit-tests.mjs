import { spawnSync } from "node:child_process";
import { realpathSync } from "node:fs";
import path from "node:path";

// On Windows, starting Vitest from "c:\" instead of "C:\" makes it load itself
// twice and find no tests. The real path always has the right spelling.
const root = realpathSync.native(".");
const { status } = spawnSync(
  process.execPath,
  [
    path.join(root, "node_modules/vitest/vitest.mjs"),
    "run",
    ...process.argv.slice(2),
  ],
  { cwd: root, stdio: "inherit" },
);
process.exit(status ?? 1);
