import { expect, test } from "vitest";
import { setHouseholdClock } from "../lib/dates";
import { TORONTO } from "../lib/testClock";
import { momentText } from "./times";

test("says when a backup was made in the household’s time zone", () => {
  setHouseholdClock(TORONTO);
  expect(momentText(new Date("2026-12-01T08:00:00Z"))).toBe("3:00am on Dec 1, 2026");
  expect(momentText(new Date("2026-07-02T03:59:00Z"))).toBe("11:59pm on Jul 1, 2026");
});
