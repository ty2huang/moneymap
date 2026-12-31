import { waitUntil } from "cloudflare:workers";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { betterAuth } from "better-auth/minimal";
import { bearer } from "better-auth/plugins/bearer";
import type { Database } from "./db";
import * as schema from "./db/schema";
import { phoneSignIn } from "./phoneSignIn";

const DAY = 24 * 60 * 60;

// The phone app sends its session's token in the Authorization header instead of a cookie. Only the half that reads it is
// used: the other half also puts the token of every new session in a header, which would show it to scripts on web pages.
function signInByToken() {
  const { id, hooks } = bearer({ requireSignature: true });
  return { id, hooks: { before: hooks.before } };
}

// Better Auth would keep the address of people's Google pictures, which the apps don't show.
const withoutPicture = async () => ({ data: { image: null } });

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
    plugins: [signInByToken(), phoneSignIn()],
    session: { expiresIn: 30 * DAY, updateAge: DAY },
    account: { updateAccountOnSignIn: false },
    databaseHooks: {
      user: {
        create: { before: withoutPicture },
        update: { before: withoutPicture },
      },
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
