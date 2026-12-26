import type { NetWorth, ReportCell, Totals } from "@moneymap/client/data/reports";
import { expect, test } from "vitest";
import { flowsIn, lineOf, trendOf } from "./trend";

const point = (date: string, netWorth: number) => ({ date, totals: { netWorth } as Totals });
const netWorth: NetWorth = {
  points: [
    point("2025-11-30", 100),
    point("2025-12-31", 300),
    point("2026-01-31", 250),
    point("2026-02-10", 700),
  ],
  leftOut: [],
};

test("compares today with the first month", () => {
  expect(trendOf(netWorth, null)).toEqual({
    values: [100, 300, 250, 700],
    change: 600,
    since: "2025-11",
  });
});

test("starts with the household's start date", () => {
  expect(trendOf(netWorth, "2026-01")).toMatchObject({ change: 450, since: "2026-01" });
  expect(trendOf(netWorth, "2026-02")).toBeNull();
});

test("adds up what came in and went out in a month", () => {
  const cell = (month: string, section: ReportCell["section"], amount: number): ReportCell => ({
    month,
    section,
    categoryId: null,
    accountId: null,
    amount,
  });
  const cells = [
    cell("2026-02", "income", 500),
    cell("2026-02", "expenses", 200),
    cell("2026-02", "loanInterest", 40),
    cell("2026-01", "expenses", 900),
  ];
  expect(flowsIn("2026-02", cells)).toEqual({ cameIn: 500, wentOut: 240 });
});

test("a line goes from the lowest to the highest", () => {
  const box = { width: 100, top: 10, bottom: 50 };
  expect(lineOf([0, 100, 50], box)).toEqual([
    [0, 50],
    [50, 10],
    [100, 30],
  ]);
  expect(lineOf([7, 7], box)).toEqual([
    [0, 30],
    [100, 30],
  ]);
});
