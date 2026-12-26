import { dateOn, dateParts, todayISO } from "@moneymap/client/lib/dates";
import type { Filters } from "@moneymap/client/lib/filters";
import { includesMonth, type Months } from "@moneymap/client/lib/months";
import type { SheetData, SheetRow, SheetSource } from "./types";

function dateWithin(months: Months | undefined, preferred: string | undefined): string {
  const isIn = (date: string) => !months || includesMonth(months, date.slice(0, 7));
  const found = [preferred, todayISO()].find((date) => date !== undefined && isIn(date));
  if (found) return found;
  const last = months?.findLast((month) => month !== "current");
  if (!last) return todayISO();
  const [y, m] = dateParts(last);
  return dateOn(y, m + 1, 0);
}

export function blankRow<R extends SheetRow, P>(
  { accountColumn, accountOf }: SheetSource<R, P>,
  { rows, accountIds, makeBlank }: SheetData<R, P>,
  filters: Filters,
  shown: readonly R[],
  lastAddedId: string | undefined,
): R {
  const lastAdded = lastAddedId && rows.find((row) => row.id === lastAddedId);
  let newest: R | undefined;
  for (const row of shown) if (!newest || row.date > newest.date) newest = row;
  const candidates = [
    ...(lastAdded ? [accountOf(lastAdded)] : []),
    ...(newest ? [accountOf(newest)] : []),
    ...(filters[accountColumn]?.keys ?? []),
    ...accountIds,
  ];
  const accountId = candidates.find((id) => accountIds.includes(id)) ?? "";
  const date = dateWithin(filters.date?.months, lastAdded ? lastAdded.date : undefined);
  return makeBlank(date, accountId);
}
