import { expect, test } from "vitest";
import { changesTo } from "./changes";

test("a form sends only what it changed, and what it saw there", () => {
  const opened = { id: "a", name: "Old", balance: 100, limit: null as number | null };
  expect(changesTo(opened, { name: "New", balance: 100, limit: 5 })).toEqual({
    patch: { name: "New", limit: 5 },
    expected: { name: "Old", limit: null },
  });
  expect(changesTo(opened, { name: "Old" })).toBeNull();
});
