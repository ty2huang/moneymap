import type { CategoryBook } from "@moneymap/client/categories/book";
import type { Category, Flow } from "@moneymap/client/data/model";
import { same } from "@moneymap/client/lib/words";
import type { TransactionRow } from "@moneymap/client/transactions/rows";

const MOST = 5;
// How far back to look for what's used a lot.
const RECENT = 200;

// The categories that someone probably wants: those that this payee had, then the ones used most lately.
export function suggestedCategories(
  // The latest first.
  rows: readonly TransactionRow[],
  book: CategoryBook,
  type: Flow,
  payee: string,
): Category[] {
  const used = rows.filter((row) => row.type === type && row.categoryId);
  const counts = new Map<string, number>();
  const count = (row: TransactionRow, by: number) => {
    const id = row.categoryId ?? "";
    counts.set(id, (counts.get(id) ?? 0) + by);
  };
  for (const row of used.slice(0, RECENT)) count(row, 1);
  if (payee.trim()) {
    for (const row of used) if (same(row.payee, payee)) count(row, RECENT);
  }
  return [...counts]
    .sort(([, a], [, b]) => b - a)
    .flatMap(([id]) => {
      const category = book.get(id);
      const parent = book.categoryOf(id);
      return category && !category.hidden && !parent?.hidden ? [category] : [];
    })
    .slice(0, MOST);
}
