import { expect, test } from "vitest";
import type { NetWorth, Totals } from "../data/reports";
import { lineOf, trendOf } from "./trend";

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

test("compares today with the first point", () => {
  expect(trendOf(netWorth, null)).toEqual({
    values: [100, 300, 250, 700],
    change: 600,
    since: "2025-11-30",
  });
});

test("a change of cents is none", () => {
  const points = [point("2025-12-31", 100), point("2026-01-31", 149)];
  expect(trendOf({ points, leftOut: [] }, null)).toMatchObject({ change: 0 });
});

test("starts at the end of the month before the household's start date", () => {
  expect(trendOf(netWorth, "2026-01")).toMatchObject({ change: 400, since: "2025-12-31" });
  expect(trendOf(netWorth, "2026-02")).toMatchObject({ change: 450, since: "2026-01-31" });
  expect(trendOf(netWorth, "2026-03")).toBeNull();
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
