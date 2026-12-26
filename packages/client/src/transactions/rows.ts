import type { CategoryBook } from "../categories/book";
import type { Records, Reimbursement, Transaction } from "../data/model";
import { type Currency, centsText, money, type Total } from "../lib/money";

export interface TransactionRow extends Transaction {
  isNew?: boolean;
  currency: Currency;
  // Paid back so far. On income, how much of it pays expenses back.
  linked: number;
  owed: number;
}
export type TransactionPatch = Partial<Omit<Transaction, "id">>;

export const NEW_ROW = "new";

export const blankTransaction = (
  date: string,
  accountId: string,
  currency: Currency,
): TransactionRow => ({
  id: NEW_ROW,
  isNew: true,
  date,
  type: "expense",
  accountId,
  amount: null,
  payee: "",
  categoryId: null,
  description: "",
  reimbursable: 0,
  currency,
  linked: 0,
  owed: 0,
});

export function linkedTotals(links: Iterable<Reimbursement>): Map<string, number> {
  const totals = new Map<string, number>();
  for (const { expenseId, depositId, amount } of links) {
    totals.set(expenseId, (totals.get(expenseId) ?? 0) + amount);
    totals.set(depositId, (totals.get(depositId) ?? 0) + amount);
  }
  return totals;
}

// Unchanged rows stay the same objects, so only the others are drawn again.
export function makeRowBuilder() {
  let last = new Map<string, { from: Transaction; row: TransactionRow }>();
  return (
    transaction: Records["transaction"],
    reimbursement: Records["reimbursement"],
    account: Records["account"],
  ): TransactionRow[] => {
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

export const signedCents = ({ type, amount }: Transaction) =>
  amount === null ? null : type === "income" ? amount : -amount;

// The opposite sign to the amount: + is coming back to you, and − is income that pays an expense
// back.
export const toReimburse = (row: TransactionRow) =>
  (row.type === "income" ? -row.linked : row.reimbursable) || null;

// What a search looks through.
export function searchTexts(
  row: TransactionRow,
  book: CategoryBook,
  accountName: (id: string) => string,
): string[] {
  const amounts =
    row.amount === null ? [] : [money(signedCents(row) ?? 0, row.currency), centsText(row.amount)];
  return [
    row.payee,
    row.description,
    accountName(row.accountId),
    book.pathOf(row.categoryId),
    ...amounts,
  ];
}

export type LinkState =
  // Someone still owes some of it back.
  | { is: "owed"; owed: number; isPartlyPaid: boolean }
  | { is: "paidBack" }
  // Income that pays expenses back.
  | { is: "paysBack"; amount: number };

export function linkStateOf(row: TransactionRow): LinkState | null {
  if (row.reimbursable) {
    return row.owed
      ? { is: "owed", owed: row.owed, isPartlyPaid: row.linked > 0 }
      : { is: "paidBack" };
  }
  return row.type === "income" && row.amount && row.linked
    ? { is: "paysBack", amount: row.linked }
    : null;
}

export function totalsOf(rows: readonly TransactionRow[]): Total[] {
  const each = (cents: (row: TransactionRow) => number) =>
    rows.map((row) => ({ cents: cents(row), currency: row.currency }));
  const of = (type: TransactionRow["type"]) =>
    each((row) => (row.type === type ? (row.amount ?? 0) : 0));
  return [
    { label: "Income", amounts: of("income") },
    { label: "Expenses", amounts: of("expense") },
    { label: "Owed back", amounts: each(({ owed }) => owed) },
  ];
}
