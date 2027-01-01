import { makeBook } from "@moneymap/client/categories/book";
import { account } from "@moneymap/client/data/testRecords";
import { categorySuggester } from "@moneymap/client/transactions/payees";
import {
  blankTransaction,
  type TransactionPatch,
  type TransactionRow,
} from "@moneymap/client/transactions/rows";
import { records, row, rows } from "@moneymap/client/transactions/testTransactions";
import { describe, expect, test } from "vitest";
import { filledBlock, pastedBlock, readBlock } from "../sheet/blocks";
import { listedOptions, moveOption, openDraft, readDraft } from "../sheet/draft";
import { skippedText } from "../sheet/messages";
import type { Column, Option } from "../sheet/types";
import { categoryIdFilter, transactionColumns, unsortedFilter } from "./columns";

describe("columns", () => {
  const book = makeBook(records.category, "default");
  const columnsFor = (accounts = [...records.account.values()], shownBook = book) =>
    transactionColumns({
      book: shownBook,
      accounts,
      accountName: (id) => id,
      getRows: () => rows,
      suggestCategory: categorySuggester(rows, shownBook, "most-recent"),
      canEdit: true,
      openLinks: () => {},
    });
  const columns = columnsFor();
  const column = (key: string): Column<TransactionRow, TransactionPatch> => {
    const found = columns.find((x) => x.key === key);
    if (!found) throw new Error(`No ${key}`);
    return found;
  };
  const alone = { signed: false, covered: [], given: [] };
  const read = (key: string, text: string, from = "taxi", context = {}) =>
    column(key).parse(text, row(from), { ...alone, ...context });

  const blank = blankTransaction("2026-12-01", "chequing", "CAD");
  const paste = (text: string, target = blank, into = columns, from = "amount") => {
    const cell = { r: 0, id: target.id, c: into.findIndex((x) => x.key === from) };
    const block = pastedBlock(text, { cur: cell, end: cell, isWhole: false }, [target]);
    return readBlock(block, into, blank);
  };

  test("skips bad accounts without losing the other pasted rows", () => {
    const result = paste("85\t1234\n16\t DOLLARS \n15\tTypo");
    expect(result.changes).toEqual([{ row: blank, patch: { amount: 1600, accountId: "dollars" } }]);
    expect(result.skippedRows.map((x) => x.row)).toEqual([1, 3]);
    expect(skippedText("paste", result.skippedRows, result.problems)).toContain("rows 1, 3");
    expect(paste("85").changes).toEqual([{ row: blank, patch: { amount: 8500 } }]);
    expect(paste("85\n16\tdollars").skippedRows.map((x) => x.row)).toEqual([1]);
  });

  test("a pasted line that ends early leaves the rest of a saved row alone", () => {
    const inOld = { ...row("taxi"), accountId: "old", description: "To the airport" };
    const result = paste("85\n16\tdollars\tTaxi", inOld);
    expect(result.changes).toEqual([
      { row: inOld, patch: { amount: 8500 } },
      { row: blank, patch: { amount: 1600, accountId: "dollars", description: "Taxi" } },
    ]);
    expect(result.skippedRows).toEqual([]);
  });

  test("rejects a supplied blank, unknown, disabled or ambiguous account on new and existing rows", () => {
    const into = columnsFor([
      account("chequing", { last4: "1234" }),
      account("old", { disabledOn: "2026-01-01" }),
      account("one", { name: "Visa" }),
      account("two", { name: "VISA" }),
    ]);
    for (const target of [blank, row("taxi")]) {
      for (const name of ["", "Typo", "old", "Visa", "1234"]) {
        const result = paste(`85\t${name}\tNew description`, target, into);
        expect(result.changes).toEqual([]);
        expect(result.skippedRows).toHaveLength(1);
      }
    }
    expect(
      paste("85\t1234", blank, columnsFor([account("1234")])).changes[0]?.patch.accountId,
    ).toBe("1234");
  });

  test("a row can stay in its disabled account, but no other row can move there", () => {
    const into = columnsFor([account("chequing"), account("old", { disabledOn: "2026-01-01" })]);
    const inOld = { ...row("taxi"), accountId: "old" };
    expect(paste("85\told", inOld, into).changes[0]?.patch).toMatchObject({ amount: 8500 });
    const c = into.findIndex((x) => x.key === "account");
    const filled = (source: TransactionRow, target: TransactionRow) => {
      const block = filledBlock({ r1: 0, r2: 0, c1: c, c2: c }, 1, [source, target], into);
      return readBlock(block, into, blank);
    };
    expect(filled(inOld, { ...inOld, id: "next" }).skippedRows).toEqual([]);
    expect(filled(inOld, row("taxi")).skippedRows).toHaveLength(1);
  });

  test("a blank line in a paste adds nothing and isn’t reported", () => {
    const result = paste("85\tdollars\n\t\n16\tdollars");
    expect(result.changes.map((x) => x.patch.amount)).toEqual([8500, 1600]);
    expect(result.skippedRows).toEqual([]);
  });

  test("an empty cell pasted over a saved one empties it", () => {
    expect(paste("", row("taxi")).changes[0]?.patch).toEqual({ amount: null });
  });

  test("the picker recognizes the same case variants as the server", () => {
    const col = columnsFor([account("Σ (A+B)")]).find((x) => x.isAccount);
    if (!col) throw new Error("No account column");
    const draft = openDraft(col, blank, "ς (a+b)");
    expect(listedOptions(col, draft)).toHaveLength(1);
    expect(readDraft(col, blank, draft)).toEqual({ patch: { accountId: "Σ (A+B)" } });
  });

  test("typing requires an exact name unless a suggestion is explicitly selected", () => {
    const col = column("account");
    const typed = openDraft(col, blank, "dol");
    expect(readDraft(col, blank, typed)).toHaveProperty("error");
    expect(readDraft(col, blank, openDraft(col, blank, "1234"))).toHaveProperty("error");
    const expected = { patch: { accountId: "dollars" } };
    expect(readDraft(col, blank, moveOption(col, typed, 1))).toEqual(expected);
    expect(moveOption(col, { ...typed, error: "No such account" }, 1).error).toBeNull();
    expect(readDraft(col, blank, openDraft(col, blank, "Dollars"))).toEqual(expected);
  });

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
    expect(column("subcategory").clear(row("lunch"), alone)).toEqual({ categoryId: "food" });
  });
  test("a payee brings their usual category", () => {
    expect(read("payee", "diner")).toMatchObject({ patch: { categoryId: "food.out" } });
    const options: Option<TransactionPatch>[] = column("payee").options?.(row("taxi")) ?? [];
    expect(options).toEqual([{ label: "Diner", meta: "Food › Restaurants" }]);
    // Nothing would be filled in here.
    expect(column("payee").options?.(row("lunch"))).toEqual([{ label: "Diner", meta: "" }]);
  });
  test("a paste with a category column isn’t filled in, also where that’s blank or wrong", () => {
    const pasted = (text: string, target = blank) =>
      paste(text, target, columns, "payee").changes.map((x) => x.patch);
    expect(pasted("Diner")).toEqual([{ payee: "Diner", categoryId: "food.out" }]);
    for (const line of ["Diner\t", "Diner\t\t", "Diner\tTypo\t"]) {
      expect(pasted(line)).toEqual([{ payee: "Diner" }]);
    }
    expect(pasted("Diner\t\t\t85", row("taxi"))).toMatchObject([{ categoryId: null }]);
    expect(pasted("Diner\tFood\t\t85")).toMatchObject([{ categoryId: "food" }]);
    expect(pasted("Diner\tFood › Restaurants\t")).toMatchObject([{ categoryId: "food.out" }]);
    expect(pasted("Diner\t\tRestaurants")).toMatchObject([{ categoryId: "food.out" }]);
    expect(pasted("Diner\nDiner\tGifts")).toEqual([
      { payee: "Diner" },
      { payee: "Diner", type: "expense", categoryId: "gifts" },
    ]);
  });
  test("a category that’s hidden while the list of payees is open isn’t filled in", () => {
    const payee = column("payee");
    const draft = openDraft(payee, blank, undefined);
    const [diner] = listedOptions(payee, draft);
    expect(readDraft(payee, blank, draft, diner)).toEqual({
      patch: { payee: "Diner", categoryId: "food.out" },
    });
    const hidden = new Map([...records.category].map(([id, x]) => [id, { ...x, hidden: true }]));
    const now = columnsFor(undefined, makeBook(hidden, "default")).find((x) => x.key === "payee");
    if (!now) throw new Error("No payee");
    expect(readDraft(now, blank, draft, diner)).toEqual({ patch: { payee: "Diner" } });
    const picked = moveOption(payee, draft, 1);
    expect(readDraft(now, blank, picked)).toEqual({ patch: { payee: "Diner" } });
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

test("finds what still needs a category or subcategory", () => {
  const { filter } = unsortedFilter(makeBook(records.category, "default"));
  const keysOf = (categoryId: string | null) => filter?.keysOf?.({ ...row("lunch"), categoryId });
  for (const id of ["food", null]) expect(keysOf(id)).toEqual(["yes"]);
  for (const id of ["food.out", "gifts"]) expect(keysOf(id)).toEqual([]);
});
