import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testIgnore: "phone/**",
  // The tests share one web app and one home server, which are started for each worker.
  workers: 1,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  forbidOnly: !!process.env.CI,
  reporter: "list",
  use: {
    // Already on GitHub's computers, and on most others.
    channel: "chrome",
    locale: "en-CA",
    timezoneId: "America/Toronto",
    actionTimeout: 15_000,
    trace: "retain-on-failure",
  },
});
