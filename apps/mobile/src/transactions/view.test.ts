import {
  type Account,
  noRecords,
  type Records,
  type Transaction,
} from "@moneymap/client/data/model";
import { expect, test } from "vitest";
import { transactionBook } from "./book";
import {
  itemsOf,
  NO_CATEGORY,
  periodOptions,
  START,
  shownIn,
  stillThere,
  type View,
  wholeView,
} from "./view";

const account = { id: "chequing", name: "Everyday Chequing", currency: "CAD" } as Account;
const category = (id: string, name: string, parentId: string | null = null) => ({
  id,
  type: "expense" as const,
  name,
  parentId,
  icon: "tag",
  builtin: true,
  defaultPosition: 0,
  customPosition: null,
  hidden: false,
});
const transaction = (id: string, date: string, more: Partial<Transaction> = {}): Transaction => ({
  id,
  date,
  type: "expense",
  accountId: "chequing",
  amount: 1000,
  payee: "",
  categoryId: null,
  description: "",
  reimbursable: 0,
  ...more,
});
const byId = <T extends { id: string }>(records: T[]) => new Map(records.map((r) => [r.id, r]));

const records: Records = {
  ...noRecords(),
  account: byId([account]),
  category: byId([category("food", "Food"), category("food.out", "Restaurants", "food")]),
  transaction: byId([
    transaction("1", "2025-12-31", { categoryId: "food" }),
    transaction("2", "2026-05-02", { categoryId: "food.out", payee: "Diner" }),
    transaction("3", "2026-06-10", { payee: "City Transit" }),
    transaction("4", "2026-06-10", { payee: "Diner" }),
  ]),
};
const data = transactionBook("me")({ records } as Parameters<
  ReturnType<typeof transactionBook>
>[0]);
const shown = (view: Partial<View>, startFrom: string | null = null) =>
  shownIn(data, { ...wholeView, ...view }, startFrom).map(({ id }) => id);

test("the latest come first, and of a day the one that was added last", () => {
  expect(shown({})).toEqual(["4", "3", "2", "1"]);
});

test("a category includes its subcategories", () => {
  expect(shown({ categoryId: "food" })).toEqual(["2", "1"]);
  expect(shown({ categoryId: "food.out" })).toEqual(["2"]);
  expect(shown({ categoryId: NO_CATEGORY })).toEqual(["4", "3"]);
});

test("filters add up", () => {
  expect(shown({ period: "2026" })).toEqual(["4", "3", "2"]);
  expect(shown({ period: "2026-05" })).toEqual(["2"]);
  expect(shown({ period: "2026", q: "diner" })).toEqual(["4", "2"]);
  expect(shown({ q: "diner restaurants" })).toEqual(["2"]);
  expect(shown({ accountId: "savings" })).toEqual([]);
});

test("the household's start date holds until someone chooses other dates", () => {
  expect(shown({}, "2026-06")).toEqual(["4", "3"]);
  expect(shown({ period: START }, "2026-06")).toEqual(["4", "3"]);
  expect(shown({ period: "2025" }, "2026-06")).toEqual(["1"]);
});

test("lets go of filters by something that was deleted", () => {
  const there = { ...wholeView, categoryId: "food", accountId: "chequing", period: START };
  expect(stillThere(there, data, "2026")).toBe(there);
  expect(stillThere({ ...there, categoryId: NO_CATEGORY }, data, "2026")).toHaveProperty(
    "categoryId",
    NO_CATEGORY,
  );
  const gone = { ...wholeView, q: "bus", categoryId: "x", accountId: "x", period: START };
  expect(stillThere(gone, data, null)).toEqual({ ...wholeView, q: "bus" });
});

test("offers the last 12 months and every year with transactions", () => {
  const keys = periodOptions(data.rows, null, "2026-02-14").map(({ key }) => key);
  expect(keys.slice(0, 4)).toEqual(["all", "2026-02", "2026-01", "2025-12"]);
  expect(keys.slice(12)).toEqual(["2025-03", "2026", "2025"]);
});

test("offers years ahead that have transactions", () => {
  const keys = periodOptions(data.rows, null, "2025-02-14").map(({ key }) => key);
  expect(keys.slice(13)).toEqual(["2026", "2025"]);
});

test("a rolling start date moves with today", () => {
  const ids = (today: string) => shownIn(data, wholeView, "this-year", today).map(({ id }) => id);
  expect(ids("2025-12-31")).toEqual(["4", "3", "2", "1"]);
  expect(ids("2026-01-01")).toEqual(["4", "3", "2"]);
});

test("a day's transactions share a card", () => {
  const rows = shownIn(data, { ...wholeView, period: "2026" }, null);
  expect(itemsOf(rows)).toMatchObject([
    { is: "day", date: "2026-06-10" },
    { row: { id: "4" }, isFirst: true, isLast: false },
    { row: { id: "3" }, isFirst: false, isLast: true },
    { is: "day", date: "2026-05-02" },
    { row: { id: "2" }, isFirst: true, isLast: true },
  ]);
});
