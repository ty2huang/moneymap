import type { CategoryBook } from "../categories/book";
import type { CategorySuggestion, Flow } from "../data/model";
import { groupBy } from "../lib/groupBy";
import type { TransactionRow } from "./rows";

export const TYPES: Record<Flow, string> = { income: "Income", expense: "Expense" };

const payeeKey = (payee: string) => payee.trim().toLowerCase();

// Ids are UUIDv7, so out of those on the same day, the one added last is first.
const newestFirst = (rows: readonly TransactionRow[]) =>
  [...rows].sort((a, b) => (a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1));

export function payeesOf(rows: readonly TransactionRow[]): TransactionRow[] {
  const seen = new Map<string, TransactionRow>();
  for (const row of newestFirst(rows)) {
    const key = row.payee.toLowerCase();
    if (key && !seen.has(key)) seen.set(key, row);
  }
  return [...seen.values()];
}

type Suggested = Partial<Pick<TransactionRow, "type" | "categoryId">>;

export type SuggestCategory = (
  payee: string,
  row: Pick<TransactionRow, "type" | "categoryId" | "amount">,
  isTypeGiven?: boolean,
) => Suggested;

// Gives a transaction a category that the same payee had before, unless it's hidden now.
export function categorySuggester(
  rows: readonly TransactionRow[],
  book: CategoryBook,
  by: CategorySuggestion,
): SuggestCategory {
  const categorized = rows.filter((row) => row.categoryId);
  const byPayee = groupBy(categorized, ({ payee }) => payeeKey(payee));
  const isListed = ({ categoryId }: TransactionRow) =>
    book.categoryOf(categoryId)?.hidden === false && !book.subOf(categoryId)?.hidden;

  return (payee, row, isTypeGiven = false) => {
    const key = payeeKey(payee);
    if (!key || row.categoryId) return {};
    const past = byPayee.get(key) ?? [];
    // New rows start as expenses, so one without an amount may still become income if this payee has only ever paid you.
    const mayBeIncome = !isTypeGiven && row.type === "expense" && row.amount === null;
    const isIncome = mayBeIncome && past.length > 0 && past.every((x) => x.type === "income");
    const type = isIncome ? "income" : row.type;
    const choices = newestFirst(past.filter((x) => x.type === type && isListed(x)));
    const usual = by === "most-common" ? mostCommon(choices) : choices[0];
    return {
      ...(type !== row.type && { type }),
      ...(usual && { categoryId: usual.categoryId }),
    };
  };
}

// The groups are in the order of their newest row, so the first of the largest ones is the most recent.
function mostCommon(choices: readonly TransactionRow[]): TransactionRow | undefined {
  const groups = [...groupBy(choices, ({ categoryId }) => categoryId).values()];
  return groups.sort((a, b) => b.length - a.length)[0]?.[0];
}
