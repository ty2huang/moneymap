import { expect, test } from "vitest";
import { isIn, periodFor, periodOptions, periodText, START, yearFrom } from "./period";

const rows = [{ date: "2026-06-10" }, { date: "2025-12-31" }];

test("offers the last 12 months and every year with transactions", () => {
  const keys = periodOptions(rows, null, "2026-02-14").map(({ key }) => key);
  expect(keys.slice(0, 4)).toEqual(["all", "2026-02", "2026-01", "2025-12"]);
  expect(keys.slice(12)).toEqual(["2025-03", "2026", "2025"]);
});

test("offers years ahead that have transactions", () => {
  const keys = periodOptions(rows, null, "2025-02-14").map(({ key }) => key);
  expect(keys.slice(13)).toEqual(["2026", "2025"]);
});

test("says which dates it is", () => {
  const text = (period: string) => periodText(period, "2026-05", "2026-06-15");
  expect(["2026-06", "2026-05", "2026-02", "2025", "start", "all"].map(text)).toEqual([
    "This month",
    "Last month",
    "Feb 2026",
    "2025",
    "Since May 2026",
    "All dates",
  ]);
});

test("another page without the household's start date can still start there", () => {
  const today = "2026-02-10";
  expect(periodFor(START, "2025-09", "2025-09", today)).toBe(START);
  const from = periodFor(START, "2025-09", null, today);
  expect(isIn("2025-09-01", from, null, today)).toBe(true);
  expect(isIn("2025-08-31", from, null, today)).toBe(false);
  expect(periodText(from, null, today)).toBe("Since Sep 2025");
  expect(periodFor("2025", "2025-09", null, today)).toBe("2025");
});

test("a year starts with the household's start date", () => {
  const year = yearFrom("2024", "2024-05");
  expect(isIn("2024-04-30", year, null)).toBe(false);
  expect(isIn("2024-05-01", year, null)).toBe(true);
  expect(isIn("2024-12-31", year, null)).toBe(true);
  expect(isIn("2025-01-01", year, null)).toBe(false);
  expect(periodText(year, null)).toBe("May 2024 to Dec 2024");
  expect([yearFrom("2025", "2024-05"), yearFrom("2024", "2024-01")]).toEqual(["2025", "2024"]);
});
