import { describe, expect, test } from "vitest";
import { consequencesOf } from "./consequences";
import {
  type Asset,
  type AssetValue,
  type Category,
  noRecords,
  type Records,
  type Transaction,
} from "./model";

const transaction = (id: string, patch: Partial<Transaction>): Transaction => ({
  id,
  date: "2026-12-01",
  type: "expense",
  accountId: "chequing",
  amount: 10000,
  payee: "",
  categoryId: null,
  description: "",
  reimbursable: 0,
  ...patch,
});
const link = { id: "link", expenseId: "lunch", depositId: "pay", amount: 4000 };
const records: Records = {
  ...noRecords(),
  transaction: new Map(
    [
      transaction("lunch", { reimbursable: 5000 }),
      transaction("pay", { type: "income" }),
      transaction("gift", { type: "income" }),
    ].map((t) => [t.id, t]),
  ),
  reimbursement: new Map([[link.id, link]]),
};
const linkGift = (amount: number) =>
  ({
    op: "create",
    kind: "reimbursement",
    id: "new",
    record: { id: "new", expenseId: "lunch", depositId: "gift", amount },
  }) as const;

test("deleting a transaction deletes its links", () => {
  expect(consequencesOf([{ op: "delete", kind: "transaction", id: "pay" }], records)).toEqual([
    { op: "delete", kind: "reimbursement", id: "link" },
  ]);
});

test("deleting an account deletes its transactions and their links", () => {
  const edits = consequencesOf([{ op: "delete", kind: "account", id: "chequing" }], records);
  expect(edits.map(({ op, kind, id }) => [op, kind, id])).toEqual([
    ["delete", "transaction", "lunch"],
    ["delete", "transaction", "pay"],
    ["delete", "transaction", "gift"],
    ["delete", "reimbursement", "link"],
  ]);
});

describe("deleting a category", () => {
  const category = (id: string, parentId: string | null): Category => ({
    id,
    parentId,
    type: "expense",
    name: id,
    icon: "",
    builtin: false,
    defaultPosition: 0,
    customPosition: null,
    hidden: false,
  });
  const pets = {
    ...noRecords(),
    category: new Map([category("pets", null), category("food", "pets")].map((c) => [c.id, c])),
    transaction: new Map(
      [
        transaction("collar", { categoryId: "pets" }),
        transaction("kibble", { categoryId: "food" }),
      ].map((t) => [t.id, t]),
    ),
  };

  test("deletes its subcategories and leaves their transactions uncategorized", () => {
    expect(consequencesOf([{ op: "delete", kind: "category", id: "pets" }], pets)).toEqual([
      { op: "delete", kind: "category", id: "food" },
      { op: "update", kind: "transaction", id: "collar", patch: { categoryId: null } },
      { op: "update", kind: "transaction", id: "kibble", patch: { categoryId: null } },
    ]);
  });
  test("moves a subcategory’s transactions to its category", () => {
    expect(consequencesOf([{ op: "delete", kind: "category", id: "food" }], pets)).toEqual([
      { op: "update", kind: "transaction", id: "kibble", patch: { categoryId: "pets" } },
    ]);
  });
});

test("linking more than was reimbursable raises it", () => {
  expect(consequencesOf([linkGift(3000)], records)).toEqual([
    { op: "update", kind: "transaction", id: "lunch", patch: { reimbursable: 7000 } },
  ]);
  expect(consequencesOf([linkGift(1000)], records)).toEqual([]);
});

test("deleting an account deletes its transfers and trades, and unlinks its assets", () => {
  const transfer = {
    id: "transfer",
    date: "2026-12-01",
    receivedOn: "2026-12-01",
    fromId: "chequing",
    toId: "loan",
    sent: 100,
    received: null,
    description: "",
  };
  const asset: Asset = {
    id: "house",
    name: "House",
    type: "realEstate",
    ownerId: null,
    purchasedOn: null,
    purchasePrice: null,
    loanId: "loan",
    soldOn: null,
    soldPrice: null,
    notes: "",
  };
  const value = { id: "value", assetId: "house", date: "2026-12-01", value: 1, method: "estimate" };
  const owned: Records = {
    ...noRecords(),
    transfer: new Map([["transfer", transfer]]),
    asset: new Map([["house", asset]]),
    assetValue: new Map([["value", value as AssetValue]]),
  };
  expect(consequencesOf([{ op: "delete", kind: "account", id: "loan" }], owned)).toEqual([
    { op: "delete", kind: "transfer", id: "transfer" },
    { op: "update", kind: "asset", id: "house", patch: { loanId: null } },
  ]);
  expect(consequencesOf([{ op: "delete", kind: "asset", id: "house" }], owned)).toEqual([
    { op: "delete", kind: "assetValue", id: "value" },
  ]);
});
