import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests",
  testMatch: "**/*.spec.ts",
  fullyParallel: false,
  workers: 1,
  webServer: [
    { command: "node scripts/e2e-server.mjs", port: 5174 },
    { command: "node scripts/e2e-server.mjs --built", port: 5175 },
  ].map(({ command, port }) => ({
    command,
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    stdout: "pipe" as const,
    timeout: 60000,
  })),
  use: { baseURL: "http://127.0.0.1:5174", trace: "retain-on-failure" },
  reporter: "list",
  timeout: 30000,
});
