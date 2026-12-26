import { todayISO } from "@moneymap/client/lib/dates";
import { containsAll } from "@moneymap/client/lib/words";
import type { TransferRow } from "@moneymap/client/transfers/rows";
import { isIn, periodOf, periodStill } from "../lists/period";
import type { ListView } from "../lists/view";
import type { TransferData } from "./book";

// Without filters by something that's gone since, which would only hide everything.
export const transfersStillThere = (
  view: ListView,
  { accounts }: TransferData,
  startFrom: string | null,
): ListView => ({
  q: view.q,
  period: periodStill(view.period, startFrom),
  accountId: accounts.some(({ id }) => id === view.accountId) ? view.accountId : null,
});

export function transfersShown(
  { rows, searchText }: TransferData,
  view: ListView,
  startFrom: string | null,
  today = todayISO(),
): TransferRow[] {
  const { q, accountId } = view;
  const period = periodOf(view.period, startFrom);
  return rows.filter(
    (row) =>
      isIn(row.date, period, startFrom, today) &&
      (!accountId || row.fromId === accountId || row.toId === accountId) &&
      (!q.trim() || containsAll(searchText(row), q)),
  );
}
