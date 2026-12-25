import type { BetterAuthPlugin } from "better-auth";
import {
  addOAuthServerContext,
  createAuthEndpoint,
  createAuthMiddleware,
  getOAuthState,
} from "better-auth/api";
import { constantTimeEqual, makeSignature } from "better-auth/crypto";
import { generateState } from "better-auth/oauth2";
import { z } from "zod";

// How the phone app signs in. Google only allows that in the phone's browser, so:
//
//   1. The app makes up a secret, and opens /phone/sign-in in the browser with the secret's hash.
//   2. After Google, the browser sends the person back to the app, at an address that starts with the app's id. It has a
//      code in it.
//   3. The app trades the code and the secret for a session at /phone/session.
//
// Another app on the phone can claim the same address and get the code, but not the secret, which never left the app. That
// is what PKCE does: https://www.rfc-editor.org/rfc/rfc8252#section-8.1
//
// It doesn't stop another app from starting all of this itself and passing for MoneyMap, if the person then picks their
// Google account. Only an address on a domain of MoneyMap's own would: https://www.rfc-editor.org/rfc/rfc8252#section-8.6

const APPS = ["io.github.ty2huang.moneymap", "io.github.ty2huang.moneymap.staging"] as const;
const CODE_LASTS_MS = 60_000;

const startedSchema = z.object({
  app: z.enum(APPS),
  // The SHA-256 hash of the app's secret, in base64url without padding.
  challenge: z.string().regex(/^[\w-]{43}$/),
});
const waitingSchema = startedSchema.pick({ challenge: true }).extend({ userId: z.string() });

const addressOf = (app: (typeof APPS)[number]) => `${app}://signed-in`;

const newCode = () =>
  crypto.getRandomValues(new Uint8Array(32)).toBase64({ alphabet: "base64url", omitPadding: true });

async function hashOf(text: string) {
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return new Uint8Array(hash).toBase64({ alphabet: "base64url", omitPadding: true });
}

const identifierOf = async (code: string) => `phone-sign-in:${await hashOf(code)}`;

export const phoneSignIn = () =>
  ({
    id: "phone-sign-in",
    rateLimit: [{ pathMatcher: (path) => path.startsWith("/phone/"), window: 10, max: 10 }],
    endpoints: {
      startPhoneSignIn: createAuthEndpoint(
        "/phone/sign-in",
        { method: "GET", query: startedSchema },
        async (ctx) => {
          const google = ctx.context.socialProviders.find(({ id }) => id === "google");
          if (!google) throw new Error("Google isn't set up");
          await addOAuthServerContext({ phone: ctx.query });
          const back = addressOf(ctx.query.app);
          const { state, codeVerifier } = await generateState({
            ...ctx,
            body: { callbackURL: back, errorCallbackURL: back },
          });
          const url = await google.createAuthorizationURL({
            state,
            codeVerifier,
            redirectURI: `${ctx.context.baseURL}/callback/google`,
          });
          throw ctx.redirect(url.href);
        },
      ),

      createPhoneSession: createAuthEndpoint(
        "/phone/session",
        {
          method: "POST",
          body: z.object({ code: z.string(), secret: z.string() }),
          metadata: { noStore: true },
        },
        async (ctx) => {
          const { code, secret } = ctx.body;
          const { internalAdapter } = ctx.context;
          // It works once, even with a wrong secret.
          const waiting = await internalAdapter.consumeVerificationValue(await identifierOf(code));
          const { challenge, userId } = waiting
            ? waitingSchema.parse(JSON.parse(waiting.value))
            : {};
          if (!challenge || !userId || !constantTimeEqual(await hashOf(secret), challenge)) {
            throw ctx.error("UNAUTHORIZED");
          }
          const { token } = await internalAdapter.createSession(userId);
          return ctx.json({ token: `${token}.${await makeSignature(token, ctx.context.secret)}` });
        },
      ),
    },
    hooks: {
      after: [
        {
          matcher: ({ path }) => path === "/callback/:id",
          handler: createAuthMiddleware(async (ctx) => {
            const started = startedSchema.safeParse((await getOAuthState())?.serverContext?.phone);
            const session = ctx.context.newSession?.session;
            if (!started.success || !session) return;
            const { app, challenge } = started.data;
            // This session is for the browser, which stays signed in, or out, as it was. The app gets one of its own.
            ctx.context.responseHeaders?.delete("Set-Cookie");
            const back = (answer: { code: string } | { error: string }) =>
              ctx.redirect(`${addressOf(app)}?${new URLSearchParams(answer)}`);
            const code = newCode();
            try {
              await ctx.context.internalAdapter.deleteSession(session.token);
              await ctx.context.internalAdapter.createVerificationValue({
                identifier: await identifierOf(code),
                value: JSON.stringify({ challenge, userId: session.userId }),
                expiresAt: new Date(Date.now() + CODE_LASTS_MS),
              });
            } catch (error) {
              ctx.context.logger.error("Couldn't send someone back to the phone app", error);
              throw back({ error: "internal_server_error" });
            }
            throw back({ code });
          }),
        },
      ],
    },
  }) satisfies BetterAuthPlugin;
