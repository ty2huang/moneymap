import { dateOn, dateParts, todayISO } from "@moneymap/client/lib/dates";
import { monthYearText, startMonthOf } from "@moneymap/client/lib/months";
import { containsAll } from "@moneymap/client/lib/words";
import type { TransactionRow } from "@moneymap/client/transactions/rows";
import type { StoreApi } from "zustand/vanilla";
import type { TransactionData } from "./book";

// Which transactions the list shows.
export interface View {
  q: string;
  // "all", a year or month such as "2026" or "2026-05", or "start", which is from the household's start date on. Null
  // until someone chooses, which is the start date if there is one.
  period: string | null;
  accountId: string | null;
  // A category includes its subcategories. NO_CATEGORY is transactions without one.
  categoryId: string | null;
}
export type ListView = StoreApi<View>;

export const NO_CATEGORY = "none";
export const START = "start";
export const ALL = "all";
export const wholeView: View = { q: "", period: null, accountId: null, categoryId: null };

export const periodOf = ({ period }: View, startFrom: string | null) =>
  period ?? (startFrom ? START : ALL);

// Without filters by something that was deleted since, which would only hide everything.
export function stillThere(
  view: View,
  { categories, accounts }: TransactionData,
  startFrom: string | null,
): View {
  const { period, accountId, categoryId } = view;
  const isGone = {
    period: period === START && !startFrom,
    accountId: accountId !== null && !accounts.some(({ id }) => id === accountId),
    categoryId: categoryId !== null && categoryId !== NO_CATEGORY && !categories.get(categoryId),
  };
  if (!Object.values(isGone).includes(true)) return view;
  return {
    ...view,
    ...(isGone.period && { period: null }),
    ...(isGone.accountId && { accountId: null }),
    ...(isGone.categoryId && { categoryId: null }),
  };
}

const isIn = (date: string, period: string, startFrom: string | null, today: string) => {
  if (period === ALL) return true;
  if (period === START) return !startFrom || date.slice(0, 7) >= startMonthOf(startFrom, today);
  return date.startsWith(period);
};

export function shownIn(
  { rows, categories, searchText }: TransactionData,
  view: View,
  startFrom: string | null,
  today = todayISO(),
): TransactionRow[] {
  const { q, accountId, categoryId } = view;
  const period = periodOf(view, startFrom);
  const isInCategory = (row: TransactionRow) => {
    if (!categoryId) return true;
    if (categoryId === NO_CATEGORY) return !row.categoryId;
    return (
      row.categoryId === categoryId || categories.categoryOf(row.categoryId)?.id === categoryId
    );
  };
  return rows.filter(
    (row) =>
      isIn(row.date, period, startFrom, today) &&
      (!accountId || row.accountId === accountId) &&
      isInCategory(row) &&
      (!q.trim() || containsAll(searchText(row), q)),
  );
}

const MONTHS_BACK = 12;

export function periodOptions(
  rows: readonly TransactionRow[],
  startFrom: string | null,
  today = todayISO(),
): { key: string; label: string; group?: string }[] {
  const [year, month] = dateParts(today);
  let [first, last] = [year, year];
  for (const { date } of rows) {
    const [inYear] = dateParts(date);
    first = Math.min(first, inYear);
    last = Math.max(last, inYear);
  }
  const years = Array.from({ length: last - first + 1 }, (_, i) => String(last - i));
  const months = Array.from({ length: MONTHS_BACK }, (_, i) =>
    dateOn(year, month - i, 1).slice(0, 7),
  );
  return [
    ...(startFrom
      ? [{ key: START, label: `Since ${monthYearText(startMonthOf(startFrom, today))}` }]
      : []),
    { key: ALL, label: "All dates" },
    ...months.map((key) => ({ key, label: monthYearText(key, "long"), group: "Months" })),
    ...years.map((key) => ({ key, label: key, group: "Years" })),
  ];
}

export type ListItem =
  | { is: "day"; key: string; date: string }
  | { is: "row"; key: string; row: TransactionRow; isFirst: boolean; isLast: boolean };

// A day's transactions share a card, so each one knows if it's at an end of it.
export const itemsOf = (rows: readonly TransactionRow[]): ListItem[] =>
  rows.flatMap((row, i): ListItem[] => {
    const isFirst = rows[i - 1]?.date !== row.date;
    const isLast = rows[i + 1]?.date !== row.date;
    const item: ListItem = { is: "row", key: row.id, row, isFirst, isLast };
    return isFirst ? [{ is: "day", key: row.date, date: row.date }, item] : [item];
  });
