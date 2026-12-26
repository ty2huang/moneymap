import type { Account } from "@moneymap/client/data/model";
import type { ReportFilters } from "@moneymap/client/lib/filters";
import type { Period } from "./period";

// Only what an amount in a report is made of.
export interface ReportPart {
  // Of the list's REPORT_FILTERS.
  filter: string;
  accountIds: readonly string[];
}

// What every list with dates can be searched and filtered by. Null is any of them.
export interface ListView {
  q: string;
  period: Period;
  accountId: string | null;
  part: ReportPart | null;
}

export const wholeListView: ListView = { q: "", period: null, accountId: null, part: null };

// Without accounts that were deleted since, which would only hide everything.
export function accountsStillThere(
  { accountId, part }: ListView,
  accounts: readonly Account[],
): Pick<ListView, "accountId" | "part"> {
  const isThere = (id: string | null) => accounts.some((account) => account.id === id);
  return {
    accountId: isThere(accountId) ? accountId : null,
    part: part?.accountIds.some(isThere) ? part : null,
  };
}

export const isInPart = <R>(row: R, part: ReportPart | null, filters: ReportFilters<R>): boolean =>
  !part || !!filters[part.filter]?.accountsOf(row).some((id) => part.accountIds.includes(id));

// Such as "Fee paid from Everyday Chequing".
export function partText<R>(
  { filter, accountIds }: ReportPart,
  filters: ReportFilters<R>,
  accounts: readonly Account[],
): string {
  const [only, ...others] = accounts.filter(({ id }) => accountIds.includes(id));
  const what = others.length ? `${others.length + 1} accounts` : only?.name;
  return `${filters[filter]?.label} ${what}`;
}
