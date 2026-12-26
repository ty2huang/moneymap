import { makeBook } from "@moneymap/client/categories/book";
import type { Category } from "@moneymap/client/data/model";
import { byId } from "@moneymap/client/data/testRecords";
import { blankTransaction, type TransactionRow } from "@moneymap/client/transactions/rows";
import { expect, test } from "vitest";
import { suggestedCategories } from "./suggestions";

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
    category("groceries", { parentId: "food" }),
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
  expect(names(rows)).toEqual(["groceries", "fun"]);
  expect(names(rows, "cineplex")).toEqual(["fun", "groceries"]);
});

test("leaves out hidden ones, and those for the other type", () => {
  expect(names([row("A", "old"), row("B", "salary", { type: "income" }), row("C", null)])).toEqual(
    [],
  );
});
