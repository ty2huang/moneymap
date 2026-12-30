import { setTimeout as sleep } from "node:timers/promises";

const TRY_FOR_MS = 600_000;
const TRY_EVERY_MS = 5_000;
export const ANSWER_WITHIN_MS = 10_000;

// A new version takes a moment to reach all of Cloudflare, and a new domain can take minutes to get its certificate.
export async function eventually(check: () => Promise<void>) {
  const end = Date.now() + TRY_FOR_MS;
  while (true) {
    try {
      await check();
      console.log(`✓ ${check.name}`);
      return;
    } catch (error) {
      if (Date.now() > end) throw new Error(`${check.name} failed`, { cause: error });
      await sleep(TRY_EVERY_MS);
    }
  }
}
