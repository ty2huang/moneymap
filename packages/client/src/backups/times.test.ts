import { expect, test } from "vitest";
import { TORONTO } from "../lib/testClock";
import { momentText } from "./times";

test("says when a backup was made in the household’s time zone", () => {
  expect(momentText(new Date("2026-12-01T08:00:00Z"), TORONTO)).toBe("3:00am on Dec 1, 2026");
  expect(momentText(new Date("2026-07-02T03:59:00Z"), TORONTO)).toBe("11:59pm on Jul 1, 2026");
});
