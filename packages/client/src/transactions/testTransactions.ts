import {
  type Account,
  type Category,
  noRecords,
  type Records,
  type Transaction,
} from "../data/model";
import { byId } from "../data/testRecords";
import { makeRowBuilder, type TransactionPatch, type TransactionRow } from "./rows";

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
export const transaction = (id: string, patch: TransactionPatch = {}): Transaction => ({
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
export const account = (id: string, currency: "CAD" | "USD"): Account => ({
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
export const link = { id: "link", expenseId: "lunch", depositId: "pay", amount: 4000 };
export const records: Records = {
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
export const rows = makeRowBuilder()(records.transaction, records.reimbursement, records.account);
export const row = (id: string): TransactionRow => {
  const found = rows.find((x) => x.id === id);
  if (!found) throw new Error(`No ${id}`);
  return found;
};
