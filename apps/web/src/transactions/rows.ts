/* A transaction as its page shows it: with its account's currency, and what its reimbursement links add up to. */
import type { Records, Reimbursement, Transaction } from "../data/model";
import type { Currency } from "../lib/money";

export interface TransactionRow extends Transaction {
  isNew?: boolean;
  currency: Currency;
  /** Paid back so far. On income, how much of it pays expenses back. */
  linked: number;
  /** Still to be paid back. */
  owed: number;
}
export type TransactionPatch = Partial<Omit<Transaction, "id">>;

export const NEW_ROW = "new";

export function linkedTotals(links: Iterable<Reimbursement>): Map<string, number> {
  const totals = new Map<string, number>();
  for (const { expenseId, depositId, amount } of links) {
    totals.set(expenseId, (totals.get(expenseId) ?? 0) + amount);
    totals.set(depositId, (totals.get(depositId) ?? 0) + amount);
  }
  return totals;
}

/** Rows that haven't changed stay the same objects, so only the others are drawn again. */
export function makeRowBuilder() {
  let last = new Map<string, { from: Transaction; row: TransactionRow }>();
  return ({ transaction, reimbursement, account }: Records): TransactionRow[] => {
    const totals = linkedTotals(reimbursement.values());
    const next: typeof last = new Map();
    for (const from of transaction.values()) {
      const currency = account.get(from.accountId)?.currency ?? "CAD";
      const linked = totals.get(from.id) ?? 0;
      const old = last.get(from.id);
      const isSame =
        old?.from === from && old.row.linked === linked && old.row.currency === currency;
      const owed = Math.max(0, from.reimbursable - linked);
      next.set(from.id, isSame ? old : { from, row: { ...from, currency, linked, owed } });
    }
    last = next;
    return [...next.values()].map((x) => x.row);
  };
}

/** With its sign. */
export const signedCents = ({ type, amount }: Transaction) =>
  amount === null ? null : type === "income" ? amount : -amount;

/** Opposite sign to the amount: + is coming back to you, − is the part of some income that pays an expense back. */
export const toReimburse = (row: TransactionRow) =>
  (row.type === "income" ? -row.linked : row.reimbursable) || null;
