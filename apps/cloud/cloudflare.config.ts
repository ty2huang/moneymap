import { bindings, defineConfig, exports } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig({
  worker: {
    name: "moneymap",
    compatibilityDate: "2026-12-17",
    entrypoint,
    assets: {
      notFoundHandling: "single-page-application",
      runWorkerFirst: ["/api/*"],
    },
    exports: {
      HomeServer: exports.durableObject({ storage: "sqlite" }),
      PairingCode: exports.durableObject({ storage: "sqlite" }),
    },
    env: {
      // Its query caching has to be off, or people would keep access they've lost for up to a minute.
      HYPERDRIVE: bindings.hyperdrive({
        id: "c81efd90501342adb44dc92abd60e636",
        dev: { connectionString: "postgres://postgres:postgres@127.0.0.1:54329/postgres" },
      }),
      PAIRING_TRIES: bindings.rateLimit({ namespace: "1", simple: { limit: 6, period: 60 } }),
      INVITE_TRIES: bindings.rateLimit({ namespace: "3", simple: { limit: 10, period: 60 } }),
      SERVER_CONNECTIONS: bindings.rateLimit({
        namespace: "2",
        simple: { limit: 20, period: 60 },
      }),
      APP_ORIGIN: bindings.secret(),
      AUTH_SECRET: bindings.secret(),
      GOOGLE_CLIENT_ID: bindings.secret(),
      GOOGLE_CLIENT_SECRET: bindings.secret(),
      ACCESS_TOKEN_KEYS: bindings.secret(),
      TUNNELS: bindings.secret(),
    },
    // Where the database is.
    placement: { region: "aws:us-east-1" },
    observability: { enabled: true, redactQueryString: true, traces: { enabled: true } },
  },
});
