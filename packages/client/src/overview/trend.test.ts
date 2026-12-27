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
const today = "2026-02-10";

test("compares today with the first point", () => {
  expect(trendOf(netWorth, null, today)).toEqual({
    points: [
      { date: "2025-11-30", worth: 100 },
      { date: "2025-12-31", worth: 300 },
      { date: "2026-01-31", worth: 250 },
      { date: "2026-02-10", worth: 700 },
    ],
    change: 600,
    since: "2025-11-30",
  });
});

test("there’s none while an exchange rate is missing", () => {
  expect(trendOf({ ...netWorth, leftOut: ["USD"] }, null, today)).toBeNull();
});

test("a change of cents is none", () => {
  const points = [point("2025-12-31", 100), point("2026-01-31", 149)];
  expect(trendOf({ points, leftOut: [] }, null, today)).toMatchObject({
    change: 0,
  });
});

test("starts at the end of the month before the household's start date", () => {
  expect(trendOf(netWorth, "2026-01", today)).toMatchObject({
    change: 400,
    since: "2025-12-31",
  });
  expect(trendOf(netWorth, "2026-02", today)).toMatchObject({
    change: 450,
    since: "2026-01-31",
  });
  expect(trendOf(netWorth, "2026-03", today)).toBeNull();
});

test("a line goes from the lowest to the highest, with its points where their days are", () => {
  const box = { width: 100, top: 10, bottom: 50 };
  const points = [
    { date: "2026-01-01", worth: 0 },
    { date: "2026-01-31", worth: 100 },
    { date: "2026-02-10", worth: 50 },
  ];
  expect(lineOf(points, box)).toEqual([
    [0, 50],
    [75, 10],
    [100, 30],
  ]);
  expect(
    lineOf(
      points.map((point) => ({ ...point, worth: 7 })),
      box,
    ),
  ).toEqual([
    [0, 30],
    [75, 30],
    [100, 30],
  ]);
});
