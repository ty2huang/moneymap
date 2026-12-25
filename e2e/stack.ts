import { type BrowserContext, test as base } from "@playwright/test";
import { ORIGIN, STARTS_WITHIN_MS, type Stack, startStack } from "./start.ts";

export async function signIn(stack: Stack, context: BrowserContext, name: string) {
  const value = await stack.signIn(name);
  await context.addCookies([
    { name: "moneymap.session_token", value, url: ORIGIN, httpOnly: true, sameSite: "Lax" },
  ]);
}

export const test = base.extend<object, { stack: Stack }>({
  baseURL: ORIGIN,
  stack: [
    // biome-ignore lint/correctness/noEmptyPattern: Playwright wants a pattern here.
    async ({}, provide) => {
      const stack = await startStack();
      try {
        await provide(stack);
      } finally {
        await stack.stop();
      }
    },
    { scope: "worker", timeout: 2 * STARTS_WITHIN_MS },
  ],
});
