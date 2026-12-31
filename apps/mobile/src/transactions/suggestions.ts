import { type CategoryBook, listedSubs } from "@moneymap/client/categories/book";
import type { Category, Flow } from "@moneymap/client/data/model";
import { same } from "@moneymap/client/lib/words";
import type { TransactionRow } from "@moneymap/client/transactions/rows";

const MOST = 5;
// How far back to look for what's used a lot.
const RECENT = 200;

// The ones that someone probably wants: those that this payee had, then the ones used most lately.
function byUse(
  // The latest first.
  rows: readonly TransactionRow[],
  payee: string,
  // What to count a transaction for.
  of: (row: TransactionRow) => Category | undefined,
): Category[] {
  const used = rows.flatMap((row) => {
    const category = of(row);
    return category ? [{ row, category }] : [];
  });
  const counts = new Map<Category, number>();
  const count = (category: Category, by: number) =>
    counts.set(category, (counts.get(category) ?? 0) + by);
  for (const { category } of used.slice(0, RECENT)) count(category, 1);
  if (payee.trim()) {
    for (const { row, category } of used) if (same(row.payee, payee)) count(category, RECENT);
  }
  return [...counts].sort(([, a], [, b]) => b - a).map(([category]) => category);
}

export const suggestedCategories = (
  rows: readonly TransactionRow[],
  book: CategoryBook,
  type: Flow,
  payee: string,
): Category[] =>
  byUse(rows, payee, (row) => (row.type === type ? book.categoryOf(row.categoryId) : undefined))
    .filter(({ hidden }) => !hidden)
    .slice(0, MOST);

// All of the category's subcategories, those that someone probably wants first.
export function subsByUse(
  rows: readonly TransactionRow[],
  book: CategoryBook,
  categoryId: string | null,
  payee: string,
): Category[] {
  const category = book.categoryOf(categoryId);
  if (!category) return [];
  const listed = listedSubs(book, category, categoryId);
  const used = byUse(rows, payee, (row) => {
    const sub = book.subOf(row.categoryId);
    return sub && listed.includes(sub) ? sub : undefined;
  });
  return [...new Set([...used, ...listed])];
}
