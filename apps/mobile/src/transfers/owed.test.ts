import { blankTransfer, fieldsOf } from "@moneymap/client/transfers/form";
import { expect, test } from "vitest";
import { withOwed } from "./owed";

const blank = fieldsOf(blankTransfer(new Map(), "2026-12-26", null));

test("what a card should get stays in its currency", () => {
  const same = withOwed({ ...blank, sent: "500.00" }, "500.00", true);
  expect(same).toEqual({ sent: "", received: "500.00" });
  expect(withOwed({ ...blank, ...same }, "500.00", false)).toEqual({
    sent: "500.00",
    received: "",
  });
});

test("what someone typed stays", () => {
  const typed = { sent: "300.00", received: "" };
  expect(withOwed({ ...blank, ...typed }, "500.00", true)).toEqual(typed);
  const both = { sent: "690.00", received: "500.00" };
  expect(withOwed({ ...blank, ...both }, "500.00", false)).toEqual(both);
});
