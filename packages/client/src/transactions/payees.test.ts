import { expect, test } from "vitest";
import { makeBook } from "../categories/book";
import type { CategorySuggestion, Records } from "../data/model";
import { categorySuggester } from "./payees";
import { blankTransaction, type TransactionRow } from "./rows";
import { records } from "./testTransactions";

const blank = blankTransaction("2026-12-31", "chequing", "CAD");

// The category of each of the payee's transactions, a day apart from the oldest to the latest.
const pastOf = (...categoryIds: (string | null)[]): TransactionRow[] =>
  categoryIds.map((categoryId, i) => ({
    ...blank,
    id: `t${i}`,
    date: `2026-12-0${i + 1}`,
    amount: 1000,
    payee: "Costco",
    type: categoryId?.startsWith("income") ? "income" : "expense",
    categoryId,
  }));

const bookWithout = (...hiddenIds: string[]) => {
  const category: Records["category"] = new Map(
    [...records.category].map(([id, x]) => [id, { ...x, hidden: hiddenIds.includes(id) }]),
  );
  return makeBook(category, "default");
};
const suggester = (
  rows: TransactionRow[],
  { hidden = [], by = "most-recent" }: { hidden?: string[]; by?: CategorySuggestion } = {},
) => categorySuggester(rows, bookWithout(...hidden), by);

test("suggests the payee's most recent category", () => {
  const suggest = suggester(pastOf("gifts", "gifts", "food.out", null));
  expect(suggest(" costco ", blank)).toEqual({ categoryId: "food.out" });
  expect(suggest("Costco West", blank)).toEqual({});
  expect(suggest("Costco", { ...blank, categoryId: "food" })).toEqual({});
});

test("out of those on the same day, the one added last is the most recent", () => {
  const sameDay = pastOf("gifts", "food").map((row) => ({ ...row, date: "2026-12-01" }));
  for (const rows of [sameDay, sameDay.toReversed()]) {
    expect(suggester(rows)("Costco", blank)).toEqual({ categoryId: "food" });
  }
});

test("doesn't take one payee without a name for another", () => {
  const rows = pastOf("gifts").map((row) => ({ ...row, payee: "" }));
  expect(suggester(rows)("", blank)).toEqual({});
});

test("skips hidden categories, and subcategories of hidden ones", () => {
  const rows = pastOf("gifts", "food.out");
  expect(suggester(rows, { hidden: ["food.out"] })("Costco", blank)).toEqual({
    categoryId: "gifts",
  });
  expect(suggester(rows, { hidden: ["food"] })("Costco", blank)).toEqual({ categoryId: "gifts" });
  expect(suggester(rows, { hidden: ["food", "gifts"] })("Costco", blank)).toEqual({});
});

test("suggests the payee's most common category if that's chosen", () => {
  const by = "most-common";
  expect(suggester(pastOf("gifts", "gifts", "food.out"), { by })("Costco", blank)).toEqual({
    categoryId: "gifts",
  });
  const tied = pastOf("food", "gifts", "gifts", "food.out", "food.out", "food");
  expect(suggester(tied, { by })("Costco", blank)).toEqual({ categoryId: "food" });
  expect(suggester(tied, { by, hidden: ["food.out"] })("Costco", blank)).toEqual({
    categoryId: "food",
  });
  const mostAreHidden = pastOf("food.out", "food.out", "food.out", "food", "gifts");
  expect(suggester(mostAreHidden, { by, hidden: ["food.out"] })("Costco", blank)).toEqual({
    categoryId: "gifts",
  });
});

test("becomes income only if the payee has only ever paid you", () => {
  const paid = suggester(pastOf("income.gifts"));
  expect(paid("Costco", blank)).toEqual({ type: "income", categoryId: "income.gifts" });
  expect(paid("Costco", { ...blank, amount: 500 })).toEqual({});
  expect(paid("Costco", blank, true)).toEqual({});
  expect(suggester(pastOf("income.gifts"), { hidden: ["income.gifts"] })("Costco", blank)).toEqual({
    type: "income",
  });
  const both = pastOf("food", "income.gifts");
  expect(suggester(both, { hidden: ["food"] })("Costco", blank)).toEqual({});
});
