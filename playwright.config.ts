import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "./test/e2e",
  testMatch: /.*\.spec\.ts/,
  timeout: 30_000,
  expect: { timeout: 7_000 },
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 2 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : [["list"]],
  use: {
    baseURL: "http://127.0.0.1:4798",
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 1,
    trace: "retain-on-failure",
  },
  webServer: {
    command: "node test/e2e/fixture.ts",
    url: "http://127.0.0.1:4798/healthz",
    reuseExistingServer: !process.env.CI,
    timeout: 30_000,
    env: { E2E_PORT: "4798" },
  },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
});
