import { expect, test } from "vitest";
import type { NetWorth, Totals } from "../data/reports";
import { shareText, totalsNow } from "./summary";

test.each([
  [19, 100, "19%"],
  [1, 1000, "<1%"],
  [23, 40, "58%"],
  [0, 100, "0%"],
  [-25, 1000, "−3%"],
  [-1, 1000, "0%"],
  [5, 0, "—"],
])("%i of %i is %s", (value, total, text) => expect(shareText(value, total)).toBe(text));

const totalsOf = (netWorth: number): Totals => ({
  cash: netWorth,
  investments: 0,
  creditCards: 0,
  loans: 0,
  assets: [],
  netWorth,
});
const balancesOf = (totals: Totals | null) => ({ accounts: new Map(), totals });
const history: NetWorth = {
  points: [
    { date: "2026-01-31", totals: totalsOf(1), leftOut: ["USD"] },
    { date: "2026-02-10", totals: totalsOf(2), leftOut: [] },
  ],
  leftOut: ["USD"],
};

test("today's totals come from the balances while there's no history", () => {
  expect(totalsNow(undefined, undefined).totals).toBeUndefined();
  expect(totalsNow(undefined, balancesOf(totalsOf(3))).totals?.netWorth).toBe(3);
  expect(totalsNow(history, balancesOf(totalsOf(3))).totals?.netWorth).toBe(2);
});

test("names only accounts that are left out today", () => {
  expect(totalsNow(history, balancesOf(null)).leftOut).toEqual(["USD"]);
  expect(totalsNow(history, balancesOf(totalsOf(2))).leftOut).toEqual([]);
  expect(totalsNow(history, undefined).leftOut).toEqual([]);
});
