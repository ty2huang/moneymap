import { expect, test } from "vitest";
import { dayTitle, itemsOf, latestFirst } from "./days";

test("a day's rows share a card", () => {
  const rows = [
    { id: "2", date: "2026-05-02" },
    { id: "3", date: "2026-06-10" },
    { id: "4", date: "2026-06-10" },
  ].sort(latestFirst);
  expect(itemsOf(rows)).toMatchObject([
    { is: "day", date: "2026-06-10" },
    { row: { id: "4" }, isFirst: true, isLast: false },
    { row: { id: "3" }, isFirst: false, isLast: true },
    { is: "day", date: "2026-05-02" },
    { row: { id: "2" }, isFirst: true, isLast: true },
  ]);
});

test("names a day the way people do", () => {
  const title = (date: string) => dayTitle(date, "2026-06-10");
  expect(title("2026-06-10")).toBe("Today");
  expect(title("2026-06-09")).toBe("Yesterday");
  expect(title("2026-06-08")).toBe("Monday, June 8");
  expect(title("2025-06-08")).toBe("Sunday, June 8, 2025");
});
