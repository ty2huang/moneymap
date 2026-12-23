import { expect, test } from "vitest";
import { entries } from "../migrations/meta/_journal.json";

// Drizzle skips a migration that's older than the last one applied. That happens when two branches each add one and the
// older is merged last: generate it again then.
test("dates each migration after the one before it", () => {
  const dates = entries.map(({ when }) => when);
  expect(dates).toEqual([...new Set(dates)].sort((a, b) => a - b));
});
