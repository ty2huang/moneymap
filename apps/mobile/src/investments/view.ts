import { REPORT_FILTERS, stockKey, type TradeRow } from "@moneymap/client/investments/rows";
import { todayISO } from "@moneymap/client/lib/dates";
import { containsAll } from "@moneymap/client/lib/words";
import { isIn, periodOf, periodStill } from "../lists/period";
import { accountsStillThere, isInPart, type ListView, wholeListView } from "../lists/view";
import type { TradeData } from "./book";

export interface TradeView extends ListView {
  // Its stockKey.
  stock: string | null;
}

export const wholeTradeView: TradeView = { ...wholeListView, stock: null };

// Without filters by something that's gone since, which would only hide everything.
export const tradesStillThere = (
  view: TradeView,
  { rows, accounts }: TradeData,
  startFrom: string | null,
): TradeView => ({
  q: view.q,
  period: periodStill(view.period, startFrom),
  ...accountsStillThere(view, accounts),
  stock: rows.some((row) => stockKey(row) === view.stock) ? view.stock : null,
});

export function tradesShown(
  { rows, searchText }: TradeData,
  view: TradeView,
  startFrom: string | null,
  today = todayISO(),
): TradeRow[] {
  const { q, accountId, stock, part } = view;
  const period = periodOf(view.period, startFrom);
  return rows.filter(
    (row) =>
      isIn(row.date, period, startFrom, today) &&
      (!accountId || row.accountId === accountId) &&
      isInPart(row, part, REPORT_FILTERS) &&
      (!stock || stockKey(row) === stock) &&
      (!q.trim() || containsAll(searchText(row), q)),
  );
}
