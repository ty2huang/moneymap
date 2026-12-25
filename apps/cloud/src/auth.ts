import { waitUntil } from "cloudflare:workers";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { betterAuth } from "better-auth/minimal";
import { bearer } from "better-auth/plugins/bearer";
import type { Database } from "./db";
import * as schema from "./db/schema";
import { phoneSignIn } from "./phoneSignIn";

const DAY = 24 * 60 * 60;

export function createAuth(env: Env, db: Database) {
  return betterAuth({
    baseURL: env.APP_ORIGIN,
    secret: env.AUTH_SECRET,
    database: drizzleAdapter(db, { provider: "pg", schema, usePlural: true }),
    socialProviders: {
      google: {
        clientId: env.GOOGLE_CLIENT_ID,
        clientSecret: env.GOOGLE_CLIENT_SECRET,
        // Otherwise someone signed in to one Google account couldn't pick another.
        prompt: "select_account",
      },
    },
    // The phone app sends its session's token in the Authorization header instead of a cookie.
    plugins: [bearer({ requireSignature: true }), phoneSignIn()],
    session: { expiresIn: 30 * DAY, updateAge: DAY },
    account: { updateAccountOnSignIn: false },
    databaseHooks: {
      account: {
        create: {
          // Google's tokens are only needed while signing in, so they aren't kept for someone to steal.
          before: async (account) => ({
            data: { ...account, accessToken: null, refreshToken: null, idToken: null },
          }),
        },
      },
    },
    advanced: {
      cookiePrefix: "moneymap",
      database: { generateId: () => crypto.randomUUID() },
      ipAddress: { ipAddressHeaders: ["cf-connecting-ip"] },
      backgroundTasks: { handler: waitUntil },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;
