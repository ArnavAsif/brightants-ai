import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "./tests",
  testMatch: ["e2e/**/*.spec.ts", "visual-regression/**/*.spec.ts"],
  timeout: 45000,
  retries: 0,
  // Every test starts its own browser
  workers: 3,
  fullyParallel: true,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    actionTimeout: 10_000,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
