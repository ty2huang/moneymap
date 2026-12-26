import { type BrowserContext, test as base } from "@playwright/test";
import { ORIGIN, STARTS_WITHIN_MS, type Stack, startStack } from "./start.ts";

export async function signIn(stack: Stack, context: BrowserContext, name: string) {
  const value = await stack.signIn(name);
  await context.addCookies([
    { name: "moneymap.session_token", value, url: ORIGIN, httpOnly: true, sameSite: "Lax" },
  ]);
}

interface Shared {
  // Tests with another name for it get a stack of their own, because a home server only has one household.
  stackName: string;
  stack: Stack;
}

export const test = base.extend<object, Shared>({
  baseURL: ORIGIN,
  stackName: ["", { option: true, scope: "worker" }],
  stack: [
    // Named here so that another name starts another stack.
    async ({ stackName: _ }, provide) => {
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
