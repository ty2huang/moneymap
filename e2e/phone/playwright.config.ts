import { defineConfig } from "@playwright/test";
import household from "../playwright.config.ts";

// Tests the phone app in an Android emulator or an iPhone simulator, whichever is running:
//
//   pnpm e2e:phone --project android
//
// It needs Maestro (https://maestro.dev), and MONEYMAP_APP has to be the path of the app: an .apk, or an .app for the
// simulator. The app has to be built for the address that the test's cloud is at, see .github/workflows/phone.yml.
export default defineConfig({
  ...household,
  testDir: ".",
  testIgnore: [],
  outputDir: "../test-results/phone",
  timeout: 15 * 60_000,
  projects: [{ name: "android" }, { name: "ios" }],
});
