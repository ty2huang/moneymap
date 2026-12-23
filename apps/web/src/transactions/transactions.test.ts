import { describe, expect, test } from "vitest";
import { makeBook } from "../categories/book";
import {
  type Account,
  type Category,
  noRecords,
  type Records,
  type Transaction,
} from "../data/model";
import type { Column, Option } from "../sheet/types";
import { transactionColumns } from "./columns";
import { linkOptions, planLinks } from "./links";
import { makeRowBuilder, type TransactionPatch, type TransactionRow } from "./rows";
import { planEdit } from "./rules";

const category = (id: string, type: Category["type"], name: string, parentId?: string) =>
  ({
    id,
    type,
    name,
    parentId: parentId ?? null,
    icon: "tag",
    builtin: true,
    defaultPosition: 0,
    customPosition: null,
    hidden: false,
  }) satisfies Category;
const transaction = (id: string, patch: TransactionPatch = {}): Transaction => ({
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
const account = (id: string, currency: "CAD" | "USD"): Account => ({
  id,
  name: id,
  type: "chequing",
  currency,
  institution: "",
  last4: "1234",
  ownerId: null,
  startOn: "2026-01-01",
  startBalance: 0,
  creditLimit: null,
  interestRate: null,
  disabledOn: null,
});
const byId = <T extends { id: string }>(list: T[]) => new Map(list.map((x) => [x.id, x]));

const link = { id: "link", expenseId: "lunch", depositId: "pay", amount: 4000 };
const records: Records = {
  ...noRecords(),
  account: byId([account("chequing", "CAD"), account("dollars", "USD")]),
  category: byId([
    category("food", "expense", "Food"),
    category("food.out", "expense", "Restaurants", "food"),
    category("gifts", "expense", "Gifts"),
    category("income.gifts", "income", "Gifts"),
  ]),
  transaction: byId([
    transaction("lunch", { reimbursable: 6000, payee: "Diner", categoryId: "food.out" }),
    transaction("taxi", { amount: 3000 }),
    transaction("pay", { type: "income", amount: 8000 }),
  ]),
  reimbursement: byId([link]),
};
const rows = makeRowBuilder()(records.transaction, records.reimbursement, records.account);
const row = (id: string): TransactionRow => {
  const found = rows.find((x) => x.id === id);
  if (!found) throw new Error(`No ${id}`);
  return found;
};

describe("rows", () => {
  test("say what’s paid back and what’s owed", () => {
    expect(row("lunch")).toMatchObject({ linked: 4000, owed: 2000, currency: "CAD" });
    expect(row("pay")).toMatchObject({ linked: 4000, owed: 0 });
  });
  test("stay the same objects if nothing changed", () => {
    const build = makeRowBuilder();
    const { reimbursement, account } = records;
    const [before] = build(records.transaction, reimbursement, account);
    const next = new Map(records.transaction).set("taxi", transaction("taxi", { amount: 1 }));
    expect(build(next, reimbursement, account)[0]).toBe(before);
  });
});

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

describe("saving an edit", () => {
  const plan = (id: string, patch: TransactionPatch) => planEdit(id, row(id), patch, records);

  test("sends only what changed", () => {
    expect(plan("taxi", { payee: "Cab", amount: 3000 })).toMatchObject({
      edit: { op: "update", patch: { payee: "Cab" } },
    });
    expect(plan("taxi", { amount: 3000 })).toMatchObject({ edit: null });
  });
  test("follows the rules on reimbursements", () => {
    expect(plan("lunch", { amount: 3000 })).toEqual({
      error: "$40.00 of this has been paid back. Unlink that first.",
    });
    expect(plan("lunch", { amount: 5000 })).toEqual({
      error: "$60.00 of this is marked reimbursable. Lower that first.",
    });
    expect(plan("lunch", { accountId: "dollars" })).toHaveProperty("error");
    expect(plan("pay", { type: "expense" })).toHaveProperty("error");
    expect(plan("taxi", { reimbursable: 3001 })).toEqual({
      error: "That’s more than the $30.00 you spent.",
    });
  });
  test("an expense that becomes income is no longer reimbursable", () => {
    const owed = { ...row("taxi"), reimbursable: 1000 };
    expect(planEdit("taxi", owed, { type: "income" }, records)).toMatchObject({
      edit: { patch: { type: "income", reimbursable: 0 } },
    });
  });
  test("puts nothing new in an account that was disabled meanwhile", () => {
    const old = { ...account("old", "CAD"), disabledOn: "2026-12-22" };
    const now: Records = {
      ...records,
      account: new Map(records.account).set("old", old),
      transaction: new Map(records.transaction).set(
        "kept",
        transaction("kept", { accountId: "old" }),
      ),
    };
    const refused = { error: "old is disabled." };
    expect(planEdit(null, transaction("new", { accountId: "old" }), {}, now)).toEqual(refused);
    expect(planEdit("taxi", row("taxi"), { accountId: "old" }, now)).toEqual(refused);
    const kept = transaction("kept", { accountId: "old" });
    expect(planEdit("kept", kept, { payee: "Diner" }, now)).toHaveProperty("edit.op", "update");
  });
});

describe("linking", () => {
  test("offers the other side, with what’s left of it", () => {
    const options = linkOptions(row("pay"), rows, records.reimbursement);
    expect(options.map(({ id, here, free, expected }) => ({ id, here, free, expected }))).toEqual([
      { id: "lunch", here: 4000, free: 10000, expected: 6000 },
      { id: "taxi", here: 0, free: 3000, expected: 0 },
    ]);
  });
  test("lowers first, then links", () => {
    const edits = planLinks(
      row("pay"),
      [
        { otherId: "taxi", before: undefined, amount: 2500 },
        { otherId: "lunch", before: link, amount: 1000 },
      ],
      records.reimbursement,
    );
    expect(edits).toMatchObject([
      { op: "update", id: "link", patch: { amount: 1000 } },
      { op: "create", record: { expenseId: "taxi", depositId: "pay", amount: 2500 } },
    ]);
  });
  test("unticking removes the link", () => {
    const changes = [{ otherId: "pay", before: link, amount: 0 }];
    expect(planLinks(row("lunch"), changes, records.reimbursement)).toEqual([
      { op: "delete", kind: "reimbursement", id: "link", expected: link },
    ]);
  });
  test("leaves alone the links someone else changed meanwhile", () => {
    const changes = [{ otherId: "taxi", before: undefined, amount: 2500 }];
    const edits = planLinks(row("pay"), changes, records.reimbursement);
    expect(edits.map((e) => e.op)).toEqual(["create"]);
  });
  test("says what it expects, so the server can refuse to overwrite someone else’s change", () => {
    const before = { ...link, amount: 3000 };
    const lower = [{ otherId: "lunch", before, amount: 1000 }];
    expect(planLinks(row("pay"), lower, records.reimbursement)).toMatchObject([
      { op: "update", id: "link", patch: { amount: 1000 }, expected: { amount: 3000 } },
    ]);
    const add = [{ otherId: "lunch", before: undefined, amount: 1000 }];
    expect(planLinks(row("pay"), add, records.reimbursement)).toMatchObject([
      { op: "update", id: "link", expected: { amount: 0 } },
    ]);
    expect(planLinks(row("pay"), lower, new Map())).toMatchObject([{ op: "update", id: "link" }]);
  });
});
