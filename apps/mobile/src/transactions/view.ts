import { lacksSub } from "@moneymap/client/categories/book";
import type { Flow } from "@moneymap/client/data/model";
import { todayISO } from "@moneymap/client/lib/dates";
import { containsAll } from "@moneymap/client/lib/words";
import type { TransactionRow } from "@moneymap/client/transactions/rows";
import { ALL, isIn, type Period, periodOf, periodStill } from "../lists/period";
import type { TransactionData } from "./book";

// Which transactions the list shows. Null is any of them.
export interface TransactionView {
  q: string;
  period: Period;
  accountId: string | null;
  // A category includes its subcategories. NO_CATEGORY is transactions without one, and NO_SUBCATEGORY those that
  // only have a category with subcategories.
  categoryId: string | null;
  type: Flow | null;
  reimbursed: "owed" | "paidBack" | null;
  // Cents, whatever the currency.
  least: number | null;
  most: number | null;
}

export const NO_CATEGORY = "none";
export const NO_SUBCATEGORY = "no-subcategory";
export const wholeView: TransactionView = {
  q: "",
  period: null,
  accountId: null,
  categoryId: null,
  type: null,
  reimbursed: null,
  least: null,
  most: null,
};

export const isWhole = (view: TransactionView) =>
  Object.entries({ ...wholeView, period: view.period === ALL ? ALL : null }).every(
    ([key, value]) => view[key as keyof TransactionView] === value,
  );

// Without filters by something that was deleted since, which would only hide everything.
export function stillThere(
  view: TransactionView,
  { categories, accounts }: TransactionData,
  startFrom: string | null,
): TransactionView {
  const { accountId, categoryId } = view;
  const isCategory =
    categoryId === NO_CATEGORY || categoryId === NO_SUBCATEGORY || categories.get(categoryId);
  const now = {
    ...view,
    period: periodStill(view.period, startFrom),
    accountId: accounts.some(({ id }) => id === accountId) ? accountId : null,
    categoryId: isCategory ? categoryId : null,
  };
  const isSame =
    now.period === view.period && now.accountId === accountId && now.categoryId === categoryId;
  return isSame ? view : now;
}

const isReimbursed = (row: TransactionRow, how: TransactionView["reimbursed"]) =>
  how === null || (row.reimbursable > 0 && (how === "owed" ? row.owed > 0 : !row.owed));

export function shownIn(
  { rows, categories, searchText }: TransactionData,
  view: TransactionView,
  startFrom: string | null,
  today = todayISO(),
): TransactionRow[] {
  const { q, accountId, categoryId, type, reimbursed, least, most } = view;
  const period = periodOf(view.period, startFrom);
  const isInCategory = (row: TransactionRow) => {
    if (!categoryId) return true;
    if (categoryId === NO_CATEGORY) return !row.categoryId;
    if (categoryId === NO_SUBCATEGORY) return lacksSub(categories, row.categoryId);
    return (
      row.categoryId === categoryId || categories.categoryOf(row.categoryId)?.id === categoryId
    );
  };
  return rows.filter(
    (row) =>
      isIn(row.date, period, startFrom, today) &&
      (!accountId || row.accountId === accountId) &&
      isInCategory(row) &&
      (!type || row.type === type) &&
      isReimbursed(row, reimbursed) &&
      (least === null || (row.amount ?? 0) >= least) &&
      (most === null || (row.amount ?? 0) <= most) &&
      (!q.trim() || containsAll(searchText(row), q)),
  );
}
