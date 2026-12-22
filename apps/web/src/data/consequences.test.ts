import { expect, test } from "vitest";
import { consequencesOf } from "./consequences";
import { noRecords, type Records, type Transaction } from "./model";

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

test("linking more than was reimbursable raises it", () => {
  expect(consequencesOf([linkGift(3000)], records)).toEqual([
    { op: "update", kind: "transaction", id: "lunch", patch: { reimbursable: 7000 } },
  ]);
  expect(consequencesOf([linkGift(1000)], records)).toEqual([]);
});
