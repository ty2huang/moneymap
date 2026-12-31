import { makeBook } from "@moneymap/client/categories/book";
import type { Category } from "@moneymap/client/data/model";
import { byId } from "@moneymap/client/data/testRecords";
import { blankTransaction, type TransactionRow } from "@moneymap/client/transactions/rows";
import { expect, test } from "vitest";
import { subsByUse, suggestedCategories } from "./suggestions";

const category = (id: string, more: Partial<Category> = {}): Category => ({
  id,
  type: "expense",
  name: id,
  parentId: null,
  icon: "tag",
  builtin: true,
  defaultPosition: 0,
  customPosition: null,
  hidden: false,
  ...more,
});
const book = makeBook(
  byId([
    category("food"),
    category("alcohol", { parentId: "food" }),
    category("groceries", { parentId: "food" }),
    category("restaurants", { parentId: "food" }),
    category("buffet", { parentId: "food", hidden: true }),
    category("fun"),
    category("old", { hidden: true }),
    category("salary", { type: "income" }),
  ]),
  "default",
);
const row = (payee: string, categoryId: string | null, more: Partial<TransactionRow> = {}) => ({
  ...blankTransaction("2026-06-01", "chequing", "CAD"),
  payee,
  categoryId,
  ...more,
});
const names = (rows: TransactionRow[], payee = "") =>
  suggestedCategories(rows, book, "expense", payee).map(({ id }) => id);

test("the ones used most come first, after those of the same payee", () => {
  const rows = [row("Loblaws", "groceries"), row("Metro", "groceries"), row("Cineplex", "fun")];
  expect(names(rows)).toEqual(["food", "fun"]);
  expect(names(rows, "cineplex")).toEqual(["fun", "food"]);
});

test("leaves out hidden ones, and those for the other type", () => {
  expect(names([row("A", "old"), row("B", "salary", { type: "income" }), row("C", null)])).toEqual(
    [],
  );
});

test("a category's subcategories are all there, the ones used most first", () => {
  const rows = [
    row("Diner", "restaurants"),
    row("Loblaws", "groceries"),
    row("Metro", "groceries"),
    row("Buffet", "buffet"),
    row("Cineplex", "fun"),
  ];
  const subs = (categoryId: string | null, payee = "") =>
    subsByUse(rows, book, categoryId, payee).map(({ id }) => id);
  expect(subs("food")).toEqual(["groceries", "restaurants", "alcohol"]);
  expect(subs("alcohol", "diner")).toEqual(["restaurants", "groceries", "alcohol"]);
  expect(subs("buffet")).toContain("buffet");
  expect(subs("fun")).toEqual([]);
  expect(subs(null)).toEqual([]);
});
