import { expect, test } from "vitest";
import { momentText } from "./times";

test("says when a backup was made, also in a time zone that this device doesn’t know", () => {
  const at = new Date("2026-12-01T08:00:00Z");
  expect(momentText(at, "America/Toronto")).toBe("3:00am on Dec 1, 2026");
  expect(momentText(at, "Etc/GMT+5")).toBe("3:00am on Dec 1, 2026");
  expect(momentText(at, "-03:30")).toBe("4:30am on Dec 1, 2026");
  expect(momentText(at, "+10:30")).toBe("6:30pm on Dec 1, 2026");
  expect(momentText(at, "Mars/Base")).toBe("8:00am UTC on Dec 1, 2026");
});
