import { defineConfig, devices } from "@playwright/test";
import { existsSync } from "node:fs";

if (existsSync(".env")) process.loadEnvFile(".env");

const baseURL = process.env.PLAYWRIGHT_BASE_URL || "http://localhost:3000";
export default defineConfig({
  testDir: "./tests/e2e",
  workers: 1,
  reporter: "list",
  timeout: 45000,
  use: {
    ...devices["Desktop Chrome"], baseURL, trace: "retain-on-failure",
    launchOptions: { executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH },
  },
  webServer: {
    command: "npm run start -- --hostname 127.0.0.1",
    url: baseURL + "/api/health/live",
    timeout: 45000,
    reuseExistingServer: !process.env.CI,
  },
});
