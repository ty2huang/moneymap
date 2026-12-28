import { describe, expect, it } from "vitest";
import { makeBook } from "../categories/book";
import type { Category } from "../data/model";
import type { ReportCell, ReportMode, Totals } from "../data/reports";
import { compactMoney } from "../lib/money";
import { barsOf, partsOf, segmentsOf, withoutOther } from "./breakdown";
import { choicesOf, hiddenAfter } from "./categoryChoices";
import { areDaily, monthEndsIn, type Point, pointsIn, stepsBetween, stopsIn } from "./netWorth";
import { amountIn, columnsOf, filtersBehind, hasAmounts, makePivot, sectionsOf } from "./pivot";
import { rangeOf, scaleOf, ticksFor, withLeast } from "./scale";

describe("scale", () => {
  it("has even steps around the values", () => {
    expect(ticksFor(187_000, 260_000, 4)).toEqual([180_000, 200_000, 220_000, 240_000, 260_000]);
    expect(ticksFor(-300, 900, 4)).toEqual([-500, 0, 500, 1000]);
  });

  it.each([
    [0, 0],
    [500, 500],
    [-500, -500],
  ])("has room around %i to %i", (least, most) => {
    const ticks = ticksFor(least, most, 4);
    expect(ticks.length).toBeGreaterThan(1);
    expect(ticks[0]).toBeLessThanOrEqual(least);
    expect(ticks.at(-1)).toBeGreaterThanOrEqual(most);
  });

  it("tells steps close together apart", () => {
    const textsOf = (least: number, most: number) =>
      ticksFor(least, most, 4).map((tick) => compactMoney(tick, "CAD"));
    expect(textsOf(123_450_000, 123_680_000)).toEqual(["$1.234M", "$1.235M", "$1.236M", "$1.237M"]);
    expect(textsOf(0, 90_000)).toEqual(["$0", "$250", "$500", "$750", "$1K"]);
  });

  it("makes thin parts higher without making them higher together", () => {
    expect(withLeast([100, 50], 5)).toEqual([100, 50]);
    const heights = withLeast([90, 8, 1, 1], 5);
    expect(Math.min(...heights)).toBeCloseTo(5);
    expect(heights.reduce((sum, height) => sum + height)).toBeCloseTo(100);
    const [higher = 0, lower = 0] = withLeast([9, 1], 5);
    expect(higher + lower).toBeCloseTo(10);
    expect(higher).toBeGreaterThan(3 * lower);
    expect(withLeast([], 5)).toEqual([]);
  });

  it("finds the least and the most of very many values", () => {
    expect(rangeOf(Array.from({ length: 500_000 }, (_, i) => i - 9))).toEqual([-9, 499_990]);
  });

  it("places values", () => {
    const y = scaleOf(0, 200, 100, 0);
    expect([0, 50, 200].map(y)).toEqual([100, 75, 0]);
  });
});

describe("net worth", () => {
  const totals = (patch: Partial<Totals> = {}): Totals => ({
    netWorth: 0,
    cash: 0,
    investments: 0,
    creditCards: 0,
    loans: 0,
    assets: [],
    ...patch,
  });

  it("measures changes from the end of the month before", () => {
    const points = ["2026-09-30", "2026-10-31", "2026-11-30", "2026-12-23"].map(
      (date): Point => ({ date, totals: totals(), leftOut: [] }),
    );
    const datesIn = (months: string[] | null) => pointsIn(points, months).map(({ date }) => date);
    expect(datesIn(["2026-11", "2026-12"])).toEqual(["2026-10-31", "2026-11-30", "2026-12-23"]);
    expect(datesIn(["2026-09"])).toEqual(["2026-09-30"]);
    expect(datesIn(null)).toHaveLength(4);
  });

  it("measures changes from the last day before, with a point for each day", () => {
    const points = ["2026-11-29", "2026-11-30", "2026-12-01", "2026-12-02"].map(
      (date): Point => ({ date, totals: totals(), leftOut: [] }),
    );
    expect(pointsIn(points, ["2026-12"]).map(({ date }) => date)).toEqual([
      "2026-11-30",
      "2026-12-01",
      "2026-12-02",
    ]);
  });

  it("tells days from the month ends of older servers", () => {
    const isDaily = (...dates: string[]) =>
      areDaily(dates.map((date) => ({ date, totals: totals(), leftOut: [] })));
    expect(isDaily("2026-03-07", "2026-03-08", "2026-03-09")).toBe(true);
    expect(isDaily("2026-01-31", "2026-02-28", "2026-03-01")).toBe(false);
  });

  it("finds the ends of months, and today", () => {
    const endsOf = (dates: string[]) =>
      monthEndsIn(dates.map((date) => ({ date, totals: totals(), leftOut: [] }))).map(
        (i) => dates[i],
      );
    const days = ["2025-12-30", "2025-12-31", "2026-01-30", "2026-01-31", "2026-02-01"];
    expect(endsOf(days)).toEqual(["2025-12-31", "2026-01-31", "2026-02-01"]);
    // A year later, it's the same month.
    expect(endsOf(["2025-01-31", "2026-01-31"])).toEqual(["2025-01-31", "2026-01-31"]);
    expect(endsOf([])).toEqual([]);
  });

  it("steps through the first day and the ends of months", () => {
    const stopsOf = (dates: string[]) =>
      stopsIn(dates.map((date) => ({ date, totals: totals(), leftOut: [] }))).map((i) => dates[i]);
    expect(stopsOf(["2026-01-30", "2026-01-31", "2026-02-01", "2026-02-02"])).toEqual([
      "2026-01-30",
      "2026-01-31",
      "2026-02-02",
    ]);
    expect(stopsOf(["2026-01-31", "2026-02-01"])).toEqual(["2026-01-31", "2026-02-01"]);
    // All in one month.
    expect(stopsOf(["2026-02-01", "2026-02-02", "2026-02-03"])).toEqual([
      "2026-02-01",
      "2026-02-03",
    ]);
  });

  it("says what changed net worth, and that paying down a loan adds to it", () => {
    const steps = stepsBetween(
      totals({ cash: 1000_00, loans: 500_00, investments: 200_00 }),
      totals({ cash: 700_00, loans: 300_00, investments: 200_01 }),
    );
    expect(steps.map(({ part, change }) => [part.short, change])).toEqual([
      ["Cash", -300_00],
      ["Investments", 1],
      ["Loans", 200_00],
    ]);
  });
});

describe("income and expenses", () => {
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
  const make = ({
    mode = "net" as ReportMode,
    months = ["2026-01", "2026-02"],
    hiddenIds = [] as string[],
  } = {}) =>
    makePivot(
      sectionsOf(mode, cells, { book, accounts: new Map() }),
      { months, hiddenIds: new Set(hiddenIds) },
      "Net income",
    );
  const expensesIn = (pivot: ReturnType<typeof make>) =>
    pivot.sections.find(({ id }) => id === "expense");
  const totalOf = ({ cells }: { cells: ReadonlyMap<string, number> }) =>
    [...cells.values()].reduce((sum, amount) => sum + amount, 0);

  it("adds up only the chosen months", () => {
    const { sections, net } = make();
    expect(sections.map((row) => [row.label, [...row.cells]])).toEqual([
      ["Income", [["2026-01", 5000]]],
      [
        "Expenses",
        [
          ["2026-02", 350],
          ["2026-01", 1200],
        ],
      ],
      ["Loan interest & fees", [["2026-02", 40]]],
    ]);
    expect(net.cells.get("2026-01")).toBe(3800);
    expect(net.cells.get("2026-02")).toBe(-390);
  });

  it("puts subcategories in their category, and what has none first", () => {
    const [blank, food] = expensesIn(make())?.rows ?? [];
    expect(blank).toMatchObject({ label: "(Blanks)", rows: [] });
    expect(food?.rows.map((row) => [row.label, totalOf(row)])).toEqual([
      ["(Blanks)", 200],
      ["groceries", 1000],
      ["dining", 300],
    ]);
  });

  it("doesn’t repeat a category without subcategories", () => {
    expect(make().sections[0]?.rows.map((row) => [row.label, row.rows.length])).toEqual([
      ["pay", 0],
    ]);
  });

  it("leaves out hidden categories and their subcategories, also from what an amount opens", () => {
    const expenses = expensesIn(make({ hiddenIds: ["food"] }));
    expect(expenses && totalOf(expenses)).toBe(50);
    expect(expenses?.drill?.filters.category).toEqual({ keys: [""] });
    expect(expensesIn(make())?.drill?.filters.category).toBeUndefined();
  });

  it("leaves out hidden subcategories, also from their category and what an amount opens", () => {
    const expenses = expensesIn(make({ hiddenIds: ["dining"] }));
    const food = expenses?.rows.find(({ id }) => id === "food");
    expect(expenses && totalOf(expenses)).toBe(1250);
    expect(food && totalOf(food)).toBe(1200);
    expect(food?.drill?.filters).toMatchObject({
      category: { keys: ["food"] },
      subcategory: { keys: ["", "groceries"] },
    });
    // "" is what has no category. "food" is only what's in none of its subcategories.
    expect(expenses?.drill?.filters).toEqual({
      type: { keys: ["expense"] },
      categoryId: { keys: ["", "food", "groceries"] },
    });

    const onlyBlanks = expensesIn(make({ hiddenIds: ["dining", "groceries"] }));
    expect(onlyBlanks?.rows.map(({ id, rows }) => [id, rows.length])).toEqual([
      ["expense:blank", 0],
      ["food", 0],
    ]);
    expect(onlyBlanks && totalOf(onlyBlanks)).toBe(250);
  });

  it("puts back what was left out", () => {
    const records = new Map(categories.map((x) => [x.id, x]));
    const sections = sectionsOf("net", cells, { book, accounts: new Map() });
    const choose = (hidden: string[], ticked: string[]) => {
      const choices = choicesOf(sections, records, hidden);
      const keys = choices.map(({ key }) => key);
      return [keys, hiddenAfter(ticked, choices, records, hidden)];
    };
    // A whole category, with subcategories that also were.
    const food = ["pay", "food"];
    expect(choose(["food", "groceries", "dining"], food)).toEqual([food, []]);
    expect(choose(["dining"], food)).toEqual([["pay", "food", "dining"], ["dining"]]);
    expect(choose(["dining"], ["pay", "food", "dining"])[1]).toEqual([]);
    expect(choose(["gone"], ["pay"])[1]).toEqual(["gone", "food"]);
  });

  it("has what cash flow is about instead of interest", () => {
    expect(make({ mode: "cashflow" }).sections.map(({ id }) => id)).toEqual(["income", "expense"]);
  });

  it("opens the rows behind an amount", () => {
    const { sections } = make();
    const { columns } = columnsOf(["2026-01", "2026-02"], () => false);
    const [total] = columns;
    const groceries = expensesIn({ sections, net: make().net })?.rows[1]?.rows[1];
    if (!total || !groceries) throw new Error("There should be groceries");
    expect(amountIn(groceries, total)).toBe(1000);
    expect(groceries.drill?.page).toBe("/transactions");
    expect(filtersBehind(groceries, total)).toMatchObject({
      type: { keys: ["expense"] },
      category: { keys: ["food"] },
      subcategory: { keys: ["groceries"] },
    });
  });

  it("has a column for each month of an open year, then its total", () => {
    const { years, columns } = columnsOf(["2025-12", "2026-01", "2026-02"], (_, last) => last);
    expect(years.map(({ year, isOpen }) => [year, isOpen])).toEqual([
      ["2025", false],
      ["2026", true],
    ]);
    expect(columns.map(({ id }) => id)).toEqual(["2025", "2026-01", "2026-02", "2026", "all"]);
    expect(columnsOf(["2026-01"], () => true).columns.map(({ id }) => id)).toEqual(["2026-01"]);
  });

  describe("breakdown", () => {
    const sizes = { rent: 5000, food: 2000, car: 900, fun: 800, pets: 700, gym: 600 };
    const small = { bank: 60, books: 50 };
    const [month, later] = ["2026-01", "2026-02"] as const;
    const records = Object.keys({ ...sizes, ...small }).map((id) => category(id));
    const cafe = category("cafe", { parentId: "bank" });
    const bigBook = makeBook(new Map([...records, cafe].map((x) => [x.id, x])), "name");
    const spent = (amounts: Record<string, number>, on: string = month) =>
      Object.entries(amounts).map(([id, x]) => cell(on, "expenses", x, { categoryId: id }));
    function breakDown(cells: ReportCell[], months = [month, later], hiddenIds: string[] = []) {
      const all = sectionsOf("net", cells, { book: bigBook, accounts: new Map() });
      const pivot = makePivot(all, { months, hiddenIds: new Set(hiddenIds) }, "Net");
      const isExpense = ({ id }: { id: string }) => id === "expense";
      return segmentsOf("expense", all.find(isExpense), pivot.sections.find(isExpense));
    }
    const labels = (segments: ReturnType<typeof breakDown>) => segments.map(({ row }) => row.label);

    it("has the largest first and the small ones together", () => {
      const segments = breakDown(spent({ ...sizes, ...small }));
      expect(labels(segments)).toEqual([...Object.keys(sizes), "Other"]);
      const other = segments.at(-1)?.row;
      expect(other && totalOf(other)).toBe(110);
      expect(new Set(segments.map(({ color }) => color)).size).toBe(7);
    });

    it("opens the transactions of all the small ones", () => {
      const [bar] = barsOf([month], "months");
      const all = spent({ ...sizes, ...small, cafe: 10 });
      const filtersOf = (hiddenIds: string[]) => {
        const other = breakDown(all, [month], hiddenIds).at(-1)?.row;
        if (!other || !bar) throw new Error("There should be small ones");
        return filtersBehind(other, bar);
      };
      const { date, ...filters } = filtersOf([]);
      expect(date?.months?.[0]).toBe(month);
      expect(filters).toEqual({
        type: { keys: ["expense"] },
        category: { keys: ["bank", "books"] },
      });
      // With only a part of one of them, not that part of the others.
      const { date: _, ...cut } = filtersOf(["bank:blank"]);
      expect(cut).toEqual({
        type: { keys: ["expense"] },
        categoryId: { keys: ["books", "cafe"] },
      });
    });

    it("doesn’t call a single small one other", () => {
      expect(labels(breakDown(spent({ rent: 5000, bank: 60 })))).toEqual(["rent", "bank"]);
    });

    it("keeps the colour of a category when others are filtered out", () => {
      const all = [...spent(sizes), ...spent({ gym: 50, bank: 40 }, later)];
      const colorsOf = (segments: ReturnType<typeof breakDown>) =>
        new Map(segments.map(({ row, color }) => [row.id, color]));
      const before = colorsOf(breakDown(all));
      const withoutRent = colorsOf(breakDown(all, [month, later], ["rent"]));
      expect(withoutRent.get("food")).toBe(before.get("food"));
      const after = colorsOf(breakDown(all, [later]));
      expect(after.get("gym")).toBe(before.get("gym"));
      expect(after.get("bank")).not.toBe(after.get("gym"));
      // Past the last colour too.
      const largest = Object.keys(sizes);
      const few = [...spent(sizes), ...spent(small)];
      const both = colorsOf(breakDown(few, [month], largest));
      const one = colorsOf(breakDown(few, [month], [...largest, "bank"]));
      expect(one.get("books")).toBe(both.get("books"));
      // It gives its colour to a larger one that has the same.
      const [first = ""] = largest;
      const others = largest.filter((id) => id !== first && id !== "food");
      const clash = colorsOf(breakDown(few, [month], [...others, "books"]));
      expect(clash.get(first)).toBe(before.get(first));
      expect(clash.get("bank")).not.toBe(clash.get(first));
    });

    it("shows one category by its subcategories, or itself if it has none", () => {
      const all = spent({ rent: 5000, bank: 60, cafe: 40 });
      const everything = sectionsOf("net", all, { book: bigBook, accounts: new Map() });
      const shown = { months: [month], hiddenIds: new Set<string>() };
      const [section] = makePivot(everything, shown, "Net").sections;
      const partsIn = (id: string) => {
        const row = section?.rows.find((row) => row.id === id);
        return partsOf("expense", row, row);
      };
      const names = (id: string) =>
        partsIn(id).map(({ row }) => [row.label, totalOf(row)] as const);
      expect(names("rent")).toEqual([["rent", 5000]]);
      expect(new Map(names("bank"))).toEqual(
        new Map([
          ["cafe", 40],
          ["(Blanks)", 60],
        ]),
      );
    });

    it("has each of the small ones where there’s room", () => {
      const each = withoutOther(breakDown(spent({ ...sizes, ...small })));
      expect(labels(each)).toEqual([...Object.keys(sizes), ...Object.keys(small)]);
      expect(each.some(({ isOther }) => isOther)).toBe(false);
    });

    it("counts what comes to zero together", () => {
      const refunds = [
        ...spent({ rent: 5000, bank: 20, books: -20 }),
        ...spent({ cafe: 5 }, later),
      ];
      const other = breakDown(refunds).at(-1);
      const [bar] = barsOf([month], "months");
      if (!other || !bar) throw new Error("There should be small ones");
      expect([other.row.label, amountIn(other.row, bar)]).toEqual(["Other", 0]);
      expect(hasAmounts(other.row, bar)).toBe(true);

      const [only] = breakDown([...spent({ bank: 20, cafe: -20 })]);
      expect(only?.row.label).toBe("bank");
    });

    it("has a bar for each month or year", () => {
      const months = ["2025-11", "2025-12", "2026-01"];
      expect(barsOf(months, "months").map(({ id }) => id)).toEqual(months);
      expect(barsOf(months, "years").map(({ id, months }) => [id, months.length])).toEqual([
        ["2025", 2],
        ["2026", 1],
      ]);
    });
  });
});
