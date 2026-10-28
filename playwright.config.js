import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "./tests/browser",
  webServer: {
    command: "node --env-file=.env.test server/index.js",
    url: "http://127.0.0.1:3001/api/health",
    reuseExistingServer: true,
  },
  fullyParallel: false,
  workers: 1,
  use: {
    baseURL: process.env.TEST_URL || "http://127.0.0.1:3001",
    headless: true,
  },
  reporter: "list",
});
