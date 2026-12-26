import { makeBook } from "@moneymap/client/categories/book";
import type { TransactionPatch, TransactionRow } from "@moneymap/client/transactions/rows";
import { records, row, rows } from "@moneymap/client/transactions/testTransactions";
import { describe, expect, test } from "vitest";
import type { Column, Option } from "../sheet/types";
import { categoryIdFilter, transactionColumns } from "./columns";

describe("columns", () => {
  const columns = transactionColumns({
    book: makeBook(records.category, "default"),
    accounts: [...records.account.values()],
    accountName: (id) => id,
    getRows: () => rows,
    canEdit: true,
    openLinks: () => {},
  });
  const column = (key: string): Column<TransactionRow, TransactionPatch> => {
    const found = columns.find((x) => x.key === key);
    if (!found) throw new Error(`No ${key}`);
    return found;
  };
  const read = (key: string, text: string, from = "taxi", context = {}) =>
    column(key).parse(text, row(from), { signed: false, given: [], ...context });

  test("a sign on an amount sets the type", () => {
    expect(read("amount", "25")).toEqual({ patch: { amount: 2500 } });
    expect(read("amount", "+25")).toEqual({ patch: { amount: 2500, type: "income" } });
    expect(read("amount", "25", "taxi", { signed: true })).toEqual({
      patch: { amount: 2500, type: "income" },
    });
    expect(read("amount", "0")).toHaveProperty("error");
  });
  test("changing the type clears a category that doesn’t fit", () => {
    expect(read("type", "income", "lunch")).toEqual({
      patch: { type: "income", categoryId: null },
    });
  });
  test("a category name used twice goes by the row’s type", () => {
    expect(read("category", "gifts", "taxi")).toMatchObject({ patch: { categoryId: "gifts" } });
    expect(read("category", "gifts", "pay")).toMatchObject({
      patch: { categoryId: "income.gifts" },
    });
  });
  test("the categories to choose from have no subcategories", () => {
    const labels = column("category")
      .options?.(row("lunch"))
      .map(({ label }) => label);
    expect(labels).toContain("Food");
    expect(labels).not.toContain("Restaurants");
  });

  test("choosing the category it’s in keeps the subcategory", () => {
    expect(read("category", "Food", "lunch")).toEqual({ patch: {} });
    expect(column("subcategory").clear(row("lunch"), { signed: false, given: [] })).toEqual({
      categoryId: "food",
    });
  });
  test("a payee brings their usual category", () => {
    expect(read("payee", "diner")).toMatchObject({ patch: { categoryId: "food.out" } });
    const options: Option<TransactionPatch>[] = column("payee").options?.(row("taxi")) ?? [];
    expect(options.map((x) => x.label)).toEqual(["Diner"]);
  });
  test("reimbursable can be a share of the amount", () => {
    expect(read("reimbursable", "50%")).toEqual({ patch: { reimbursable: 1500 } });
    expect(read("reimbursable", "5", "pay")).toHaveProperty("error");
  });
});

test("tells a category from its subcategories, and from what has neither", () => {
  const { filter } = categoryIdFilter(makeBook(records.category, "default"));
  const itemOf = (categoryId: string | null) => filter?.item?.({ ...row("lunch"), categoryId });
  expect(itemOf("food")).toEqual({ key: "food", label: "Food (no subcategory)" });
  expect(itemOf("food.out")).toEqual({ key: "food.out", label: "Food › Restaurants" });
  expect(itemOf("gifts")).toEqual({ key: "gifts", label: "Gifts" });
  expect(itemOf(null)).toBeNull();
  expect(itemOf("gone")).toBeNull();
});
