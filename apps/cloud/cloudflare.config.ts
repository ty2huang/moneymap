import { bindings, defineConfig, exports } from "cf/config";
import { DEPLOYMENTS, isDeployment } from "./deployments.ts";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

export default defineConfig(({ mode }) => {
  // Development and tests have a mode of their own, and use neither's database.
  const { worker, hyperdrive, rateLimits } = DEPLOYMENTS[isDeployment(mode) ? mode : "production"];
  return {
    worker: {
      name: worker,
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
          id: hyperdrive,
          dev: { connectionString: "postgres://postgres:postgres@127.0.0.1:54329/postgres" },
        }),
        PAIRING_TRIES: bindings.rateLimit({
          namespace: rateLimits.pairing,
          simple: { limit: 6, period: 60 },
        }),
        INVITE_TRIES: bindings.rateLimit({
          namespace: rateLimits.invites,
          simple: { limit: 10, period: 60 },
        }),
        SERVER_CONNECTIONS: bindings.rateLimit({
          namespace: rateLimits.connections,
          simple: { limit: 20, period: 60 },
        }),
        APP_ORIGIN: bindings.secret(),
        AUTH_SECRET: bindings.secret(),
        GOOGLE_CLIENT_ID: bindings.secret(),
        GOOGLE_CLIENT_SECRET: bindings.secret(),
        ACCESS_TOKEN_KEYS: bindings.secret(),
        TUNNELS: bindings.secret(),
      },
      // Where the databases are.
      placement: { region: "aws:us-east-1" },
      observability: { enabled: true, redactQueryString: true, traces: { enabled: true } },
    },
  };
});
