import { cloudflareTest } from "@cloudflare/vitest-plugin";
import { defineConfig } from "vitest/config";

export default defineConfig({
  plugins: [
    cloudflareTest(({ inject }) => ({
      config: true,
      remoteBindings: false,
      miniflare: {
        hyperdrives: { HYPERDRIVE: inject("databaseUrl") },
        bindings: {
          APP_ORIGIN: "https://moneymap.test",
          AUTH_SECRET: "only-for-tests-only-for-tests-only",
          GOOGLE_CLIENT_ID: "test-client",
          GOOGLE_CLIENT_SECRET: "test-secret",
          // Made up for these tests.
          ACCESS_TOKEN_KEYS: JSON.stringify([
            {
              kty: "OKP",
              crv: "Ed25519",
              d: "nWGxne_9WmC6hEr0kuwsxERJxWl7MmkZcDusAxyuf2A",
              x: "11qYAYKxCrfVS_7TyWQHOg7hcvPapiMlrwIaaPcHURo",
            },
          ]),
          TUNNELS: "off",
        },
      },
    })),
  ],
  test: {
    globalSetup: ["./test/globalSetup.ts"],
    // The first test of a file also waits for the Worker to start, which has taken 20 seconds on GitHub's Windows
    // machines while they run the other tests.
    testTimeout: 60_000,
    // The default of a second is too short for those machines.
    expect: { poll: { timeout: 20_000 } },
  },
});
