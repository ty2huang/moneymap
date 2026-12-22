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
  test: { globalSetup: ["./test/globalSetup.ts"], testTimeout: 20_000 },
});
