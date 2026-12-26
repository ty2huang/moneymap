import { todayISO } from "@moneymap/client/lib/dates";
import { containsAll } from "@moneymap/client/lib/words";
import { REPORT_FILTERS, type TransferRow } from "@moneymap/client/transfers/rows";
import { isIn, periodOf, periodStill } from "../lists/period";
import { accountsStillThere, isInPart, type ListView } from "../lists/view";
import type { TransferData } from "./book";

// Without filters by something that's gone since, which would only hide everything.
export const transfersStillThere = (
  view: ListView,
  { accounts }: TransferData,
  startFrom: string | null,
): ListView => ({
  q: view.q,
  period: periodStill(view.period, startFrom),
  ...accountsStillThere(view, accounts),
});

// Whose money came in or went out, if that's what is shown.
export function onlyAccountIn({ accountId, part }: ListView): string | null {
  const [only = null, ...others] = part?.filter === "loan" ? part.accountIds : [];
  return accountId ?? (others.length ? null : only);
}

export function transfersShown(
  { rows, searchText }: TransferData,
  view: ListView,
  startFrom: string | null,
  today = todayISO(),
): TransferRow[] {
  const { q, accountId, part } = view;
  const period = periodOf(view.period, startFrom);
  return rows.filter(
    (row) =>
      isIn(row.date, period, startFrom, today) &&
      (!accountId || row.fromId === accountId || row.toId === accountId) &&
      isInPart(row, part, REPORT_FILTERS) &&
      (!q.trim() || containsAll(searchText(row), q)),
  );
}
