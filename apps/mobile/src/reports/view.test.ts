import type { Point } from "@moneymap/client/reports/netWorth";
import type { Pivot, PivotRow } from "@moneymap/client/reports/pivot";
import { expect, test } from "vitest";
import { ALL, START } from "../lists/period";
import { NO_CATEGORY } from "../transactions/view";
import { behind, flowBars, flowsIn, linesFor, titleFor, yearEnds } from "./view";

const row = (id: string, amounts: Record<string, number>, rest: Partial<PivotRow> = {}) => ({
  id,
  label: id,
  level: "category" as const,
  cells: new Map(Object.entries(amounts)),
  rows: [],
  drill: null,
  ...rest,
});
const food = row("food", { "2026-01": 300, "2026-02": 100 });
const travel = row("travel", { "2026-01": 500 });
const fees = row("accounts", { "2026-02": 200 }, { level: "section" });
const pay = row("pay", { "2026-01": 900, "2026-02": 900 });
const pivot: Pivot = {
  sections: [
    row("income", { "2026-01": 900, "2026-02": 900 }, { rows: [pay] }),
    row("expense", { "2026-01": 800, "2026-02": 100 }, { rows: [food, travel] }),
    fees,
  ],
  net: row("net", {}),
};
const january = { id: "2026-01", label: "Jan 2026", months: ["2026-01"] };
const both = { id: "2026", label: "2026", months: ["2026-01", "2026-02"] };

test("adds up what came in and went out", () => {
  expect(flowsIn(pivot, january)).toEqual({ cameIn: 900, wentOut: 800 });
  expect(flowsIn(pivot, both)).toEqual({ cameIn: 1800, wentOut: 1100 });
});

test("lists categories from high to low, with fees as one of them", () => {
  const idsOf = (period: typeof both) =>
    linesFor(pivot, "expense", period).map((line) => [line.row.id, line.amount]);
  expect(idsOf(both)).toEqual([
    ["travel", 500],
    ["food", 400],
    ["accounts", 200],
  ]);
  expect(idsOf(january)).toEqual([
    ["travel", 500],
    ["food", 300],
  ]);
  expect(linesFor(pivot, "income", both).map((line) => line.row.id)).toEqual(["pay"]);
});

test("has a bar for each month, or for each year when there are many", () => {
  const months = (count: number) =>
    Array.from(
      { length: count },
      (_, i) => `${2024 + Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, "0")}`,
    );
  expect(flowBars(months(24))).toHaveLength(24);
  expect(flowBars(months(25)).map(({ id }) => id)).toEqual(["2024", "2025", "2026"]);
});

test("says what the total is for", () => {
  const title = (period: string) => titleFor("Net", period, "2025-09", "2026-02-10");
  expect(title(ALL)).toBe("Net, all dates");
  expect(title(START)).toBe("Net since Sep 2025");
  expect(title("2026")).toBe("Net for 2026");
  expect(title("2026-02")).toBe("Net for this month");
  expect(title("2025-11")).toBe("Net for Nov 2025");
});

test("finds the transactions behind an amount", () => {
  const viewOf = (filters: NonNullable<PivotRow["drill"]>["filters"]) =>
    behind(row("x", {}, { drill: { page: "/transactions", filters } }))?.view;
  const type = { keys: ["expense"] };
  expect(viewOf({ type, category: { keys: ["food"] } })).toMatchObject({
    type: "expense",
    categoryId: "food",
  });
  expect(viewOf({ type, category: { keys: [""] } })).toMatchObject({ categoryId: NO_CATEGORY });
  expect(viewOf({ type, category: { keys: ["food"] }, subcategory: { keys: ["out"] } })).toEqual(
    expect.objectContaining({ categoryId: "out" }),
  );
});

test("doesn't open a list that would show more than the amount", () => {
  const isOpenable = (subs: string[]) =>
    behind(
      row(
        "x",
        {},
        {
          drill: {
            page: "/transactions",
            filters: { category: { keys: ["food"] }, subcategory: { keys: subs } },
          },
        },
      ),
    ) !== null;
  expect(isOpenable([""])).toBe(false);
  expect(isOpenable(["out", "groceries"])).toBe(false);
});

test("finds the transfers and trades behind an amount", () => {
  const drill = (page: "/transfers" | "/investments", filter: string, keys: string[]) =>
    behind(row("x", {}, { drill: { page, filters: { [filter]: { keys } } } }));
  expect(drill("/transfers", "account", ["loan"])).toMatchObject({
    page: "transfers",
    view: { accountId: "loan", part: null },
  });
  expect(drill("/transfers", "feePayer", ["chequing"])).toMatchObject({
    view: { accountId: null, part: { filter: "feePayer", accountIds: ["chequing"] } },
  });
  expect(drill("/investments", "tradedIn", ["a", "b"])).toMatchObject({
    page: "investments",
    view: { accountId: null, part: { filter: "tradedIn", accountIds: ["a", "b"] } },
  });
});

test("keeps the ends of years, the first point and the last", () => {
  const points = ["2024-11-30", "2024-12-31", "2025-06-30", "2025-12-31", "2026-02-10"];
  const shown = yearEnds(points.map((date) => ({ date }) as Point));
  expect(shown.map(({ date }) => date)).toEqual([
    "2024-11-30",
    "2024-12-31",
    "2025-12-31",
    "2026-02-10",
  ]);
});
