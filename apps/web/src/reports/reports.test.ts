import { describe, expect, it } from "vitest";
import { makeBook } from "../categories/book";
import type { Category } from "../data/model";
import type { ReportCell } from "../data/reports";
import { isInRange, monthsSince, rangeOptions, rangeText } from "./range";
import { heightIn, scaleFor } from "./scale";
import { makeStatement, type StatementOptions } from "./statement";

const TODAY = "2026-12-23";

describe("range", () => {
  it("goes from its start to this month", () => {
    const starts = (range: string, month: string) => isInRange(month, range, TODAY);
    expect(starts("last-12", "2026-01")).toBe(true);
    expect(starts("last-12", "2025-12")).toBe(false);
    expect(starts("this-year", "2026-01")).toBe(true);
    expect(starts("2025", "2026-03")).toBe(true);
    expect(starts("2025", "2024-12")).toBe(false);
    expect(starts("2025-06", "2025-05")).toBe(false);
    expect(starts("all", "2027-01")).toBe(false);
  });

  it("can be one year", () => {
    expect(isInRange("2025-12", "only-2025", TODAY)).toBe(true);
    expect(isInRange("2026-01", "only-2025", TODAY)).toBe(false);
  });

  it("offers each past year, and the one in use", () => {
    expect(rangeOptions("2024-05", "2025-06", TODAY)).toEqual([
      "all",
      "last-12",
      "this-year",
      "only-2025",
      "only-2024",
      "2025-06",
    ]);
    expect(rangeOptions(undefined, "all", TODAY)).toEqual(["all", "last-12", "this-year"]);
    expect(rangeText("2025-06")).toBe("Since Jun 2025");
    expect(rangeText("only-2025")).toBe("2025 only");
  });

  it("has the months without anything in them too", () => {
    expect(monthsSince("2026-10", TODAY)).toEqual(["2026-10", "2026-11", "2026-12"]);
    expect(monthsSince(undefined, TODAY)).toEqual(["2026-12"]);
    expect(monthsSince("2027-02", TODAY)).toEqual(["2026-12"]);
  });
});

describe("scale", () => {
  it("has even steps around the values", () => {
    const scale = scaleFor([18_700_000, 26_000_000], { fromZero: false });
    expect(scale.low).toBeLessThanOrEqual(18_700_000);
    expect(scale.high).toBeGreaterThanOrEqual(26_000_000);
    expect(scale.ticks).toHaveLength(5);
  });

  it("includes zero for columns", () => {
    const scale = scaleFor([-300, 900], { fromZero: true });
    expect(scale.ticks).toContain(0);
    expect(heightIn(scale, scale.low)).toBe(0);
    expect(heightIn(scale, scale.high)).toBe(1);
  });

  it.each([[[]], [[0]], [[500]], [[-500, -500]]])("has room around %j", (values) => {
    for (const fromZero of [true, false]) {
      const scale = scaleFor(values, { fromZero });
      expect(scale.high).toBeGreaterThan(scale.low);
      expect(scale.ticks.length).toBeLessThan(8);
    }
  });
});

describe("statement", () => {
  const category = (id: string, patch: Partial<Category> = {}): Category => ({
    id,
    name: id,
    type: "expense",
    parentId: null,
    icon: "",
    hidden: false,
    builtin: false,
    defaultPosition: 0,
    customPosition: null,
    ...patch,
  });
  const categories = [
    category("food"),
    category("groceries", { parentId: "food" }),
    category("dining", { parentId: "food", defaultPosition: 1 }),
    category("pay", { type: "income" }),
  ];
  const book = makeBook(new Map(categories.map((x) => [x.id, x])), "default");
  const cell = (
    month: string,
    section: ReportCell["section"],
    amount: number,
    of: { categoryId?: string; accountId?: string } = {},
  ): ReportCell => ({ month, section, amount, categoryId: null, accountId: null, ...of });
  const cells = [
    cell("2025-12", "expenses", 700, { categoryId: "groceries" }),
    cell("2026-01", "income", 5000, { categoryId: "pay" }),
    cell("2026-01", "expenses", 1000, { categoryId: "groceries" }),
    cell("2026-01", "expenses", 200, { categoryId: "food" }),
    cell("2026-02", "expenses", 300, { categoryId: "dining" }),
    cell("2026-02", "expenses", 50),
    cell("2026-02", "loanInterest", 40, { accountId: "gone" }),
  ];
  const make = (patch: Partial<StatementOptions> = {}) =>
    makeStatement(cells, {
      mode: "net",
      months: ["2026-01", "2026-02"],
      isYearly: false,
      book,
      accounts: new Map(),
      hiddenIds: new Set(),
      ...patch,
    });

  it("adds up only the chosen months", () => {
    const { income, spent, net } = make();
    expect(income.amounts).toEqual([5000, 0]);
    expect(spent.amounts).toEqual([1200, 390]);
    expect(net.amounts).toEqual([3800, -390]);
    expect(net.total).toBe(3410);
  });

  it("puts subcategories in their category, and what has none last", () => {
    const expenses = make().sections.find((x) => x.section === "expenses");
    expect(expenses?.parts.map((x) => x.label)).toEqual(["food", "Uncategorized"]);
    const [food, uncategorized] = expenses?.parts ?? [];
    expect(food?.parts.map((x) => [x.label, x.total])).toEqual([
      ["groceries", 1000],
      ["dining", 300],
      ["No subcategory", 200],
    ]);
    expect(uncategorized?.parts).toEqual([]);
  });

  it("doesn't repeat a category without subcategories", () => {
    const income = make().sections.find((x) => x.section === "income");
    expect(income?.parts.map((x) => [x.label, x.parts.length])).toEqual([["pay", 0]]);
  });

  it("leaves out hidden categories, with their subcategories", () => {
    expect(make({ hiddenIds: new Set(["food"]) }).spent.total).toBe(90);
    expect(make({ hiddenIds: new Set(["dining"]) }).spent.total).toBe(1290);
  });

  it("can have a column for each year", () => {
    const { periods, spent } = make({
      isYearly: true,
      months: ["2025-12", "2026-01", "2026-02"],
    });
    expect(periods).toEqual(["2025", "2026"]);
    expect(spent.amounts).toEqual([700, 1590]);
  });

  it("only has the sections of its mode", () => {
    expect(make({ mode: "cashflow" }).sections.map((x) => x.section)).toEqual([
      "income",
      "expenses",
    ]);
  });
});
