import {
  type Account,
  noRecords,
  type Records,
  type Transaction,
} from "@moneymap/client/data/model";
import { expect, test } from "vitest";
import { ALL, START } from "../lists/period";
import { transactionBook } from "./book";
import {
  isWhole,
  NO_CATEGORY,
  NO_SUBCATEGORY,
  shownIn,
  stillThere,
  type TransactionView,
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
const dataIn = (now: Records) =>
  transactionBook("me")({ records: now } as Parameters<ReturnType<typeof transactionBook>>[0]);
const data = dataIn(records);
const shown = (view: Partial<TransactionView>, startFrom: string | null = null) =>
  shownIn(data, { ...wholeView, ...view }, startFrom).map(({ id }) => id);

test("the latest come first, and of a day the one that was added last", () => {
  expect(shown({})).toEqual(["4", "3", "2", "1"]);
});

test("a category includes its subcategories", () => {
  expect(shown({ categoryId: "food" })).toEqual(["2", "1"]);
  expect(shown({ categoryId: "food.out" })).toEqual(["2"]);
  expect(shown({ categoryId: NO_CATEGORY })).toEqual(["4", "3"]);
  expect(shown({ categoryId: NO_SUBCATEGORY })).toEqual(["1"]);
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
  for (const categoryId of [NO_CATEGORY, NO_SUBCATEGORY]) {
    const view = { ...there, categoryId };
    expect(stillThere(view, data, "2026")).toBe(view);
  }
  const gone = { ...wholeView, q: "bus", categoryId: "x", accountId: "x", period: START };
  expect(stillThere(gone, data, null)).toEqual({ ...wholeView, q: "bus" });
});

test("a rolling start date moves with today", () => {
  const ids = (today: string) => shownIn(data, wholeView, "this-year", today).map(({ id }) => id);
  expect(ids("2025-12-31")).toEqual(["4", "3", "2", "1"]);
  expect(ids("2026-01-01")).toEqual(["4", "3", "2"]);
});

test("what's owed or paid back", () => {
  const owed = dataIn({
    ...records,
    transaction: byId([
      transaction("1", "2026-06-01", { reimbursable: 500 }),
      transaction("2", "2026-06-02", { reimbursable: 300 }),
      transaction("3", "2026-06-03", { type: "income", amount: 300 }),
    ]),
    reimbursement: byId([{ id: "a", expenseId: "2", depositId: "3", amount: 300 }]),
  });
  const ids = (view: Partial<TransactionView>) =>
    shownIn(owed, { ...wholeView, ...view }, null).map(({ id }) => id);
  expect(ids({ reimbursed: "owed" })).toEqual(["1"]);
  expect(ids({ reimbursed: "paidBack" })).toEqual(["2"]);
  expect(ids({ type: "income" })).toEqual(["3"]);
  expect(ids({ least: 500 })).toEqual(["2", "1"]);
  expect(ids({ most: 300 })).toEqual(["3"]);
});

test("isn't filtered with all dates", () => {
  expect(isWhole({ ...wholeView, period: ALL })).toBe(true);
  expect(isWhole({ ...wholeView, period: "2026" })).toBe(false);
  expect(isWhole({ ...wholeView, type: "income" })).toBe(false);
});
