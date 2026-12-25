import type { Flow } from "../data/model";
import { same } from "../lib/words";
import type { TransactionRow } from "./rows";

export const TYPES: Record<Flow, string> = { income: "Income", expense: "Expense" };

const newestFirst = (rows: readonly TransactionRow[]) =>
  [...rows].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));

export function payeesOf(rows: readonly TransactionRow[]): TransactionRow[] {
  const seen = new Map<string, TransactionRow>();
  for (const row of newestFirst(rows)) {
    const key = row.payee.toLowerCase();
    if (key && !seen.has(key)) seen.set(key, row);
  }
  return [...seen.values()];
}

// New rows start as expenses, so one without an amount may still become income if this payee has
// only ever paid you.
export function usualCategory(
  rows: readonly TransactionRow[],
  payee: string,
  row: Pick<TransactionRow, "type" | "categoryId" | "amount">,
  isTypeGiven = false,
): Partial<Pick<TransactionRow, "type" | "categoryId">> {
  if (row.categoryId) return {};
  const past = newestFirst(rows.filter((x) => x.categoryId && same(x.payee, payee)));
  const mayBeIncome = !isTypeGiven && row.type === "expense" && row.amount === null;
  const usual = past.find((x) => x.type === row.type) ?? (mayBeIncome ? past[0] : undefined);
  return usual ? { type: usual.type, categoryId: usual.categoryId } : {};
}
