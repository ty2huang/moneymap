import { expect, test } from "vitest";
import { owedBack } from "./toSort";

test("adds up what's owed back, each currency on its own", () => {
  expect(owedBack([{ owed: 0, currency: "CAD" }], "CAD")).toBeNull();
  const rows = [
    { owed: 184_50, currency: "CAD" },
    { owed: 0, currency: "CAD" },
    { owed: 145_00, currency: "CAD" },
  ] as const;
  expect(owedBack(rows, "CAD")).toEqual({ text: "$329.50 owed back to you", expenses: 2 });
  expect(owedBack([...rows, { owed: 20_00, currency: "USD" }], "CAD")).toEqual({
    text: "$329.50 + US$20.00 owed back to you",
    expenses: 3,
  });
});
