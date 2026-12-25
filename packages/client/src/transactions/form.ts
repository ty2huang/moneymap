import type { Account } from "../data/model";
import { centsText, parseMoney } from "../lib/money";
import type { TransactionPatch, TransactionRow } from "./rows";

// What's typed in the form.
export interface TransactionFields
  extends Pick<
    TransactionRow,
    "date" | "type" | "payee" | "categoryId" | "accountId" | "description"
  > {
  amount: string;
  reimbursable: string;
}

export interface TransactionProblem {
  field: "amount" | "date" | "account" | "reimbursable";
  message: string;
}

export const fieldsOf = (row: TransactionRow): TransactionFields => ({
  date: row.date,
  type: row.type,
  payee: row.payee,
  categoryId: row.categoryId,
  accountId: row.accountId,
  description: row.description,
  amount: row.amount === null ? "" : centsText(row.amount),
  reimbursable: row.reimbursable ? centsText(row.reimbursable) : "",
});

export function readTransaction(
  fields: TransactionFields,
  // The transaction as it was when the form opened.
  row: TransactionRow,
  accounts: readonly Account[],
): { patch: TransactionPatch } | { problem: TransactionProblem } {
  const fail = (field: TransactionProblem["field"], message: string) => ({
    problem: { field, message },
  });
  const { amount, reimbursable, ...others } = fields;
  const isExpense = fields.type === "expense";
  // Imported ones can have no amount, which shouldn't keep people from changing the rest.
  const isAsBefore = !row.isNew && amount === fieldsOf(row).amount;
  const spent = isAsBefore ? row.amount : Math.abs(parseMoney(amount)?.cents ?? 0);
  if (!spent && !isAsBefore) return fail("amount", "Enter an amount.");
  if (!fields.date) return fail("date", "Choose a date.");
  const account = accounts.find((a) => a.id === fields.accountId);
  if (account?.disabledOn && (row.isNew || account.id !== row.accountId)) {
    return fail("account", `${account.name} is disabled.`);
  }
  const back = isExpense && reimbursable.trim() ? parseMoney(reimbursable) : { cents: 0 };
  if (!back) return fail("reimbursable", "Enter an amount, or leave it empty.");
  const isLinkedIncome = !isExpense && row.linked > 0;
  return {
    patch: {
      ...others,
      payee: fields.payee.trim(),
      description: fields.description.trim(),
      amount: spent,
      ...(!isLinkedIncome && { reimbursable: Math.abs(back.cents) }),
    },
  };
}

// Where to show what planEdit has against it.
export const problemOf = (error: string, { type }: TransactionFields): TransactionProblem => ({
  field:
    type === "expense" && /reimbursable|paid back|spent/.test(error) ? "reimbursable" : "amount",
  message: error,
});
