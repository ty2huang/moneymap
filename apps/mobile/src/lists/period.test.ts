import { expect, test } from "vitest";
import { periodOptions, periodText } from "./period";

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
