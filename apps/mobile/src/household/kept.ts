import { sortedAccounts } from "@moneymap/client/data/accounts";
import type { Records } from "@moneymap/client/data/model";
import { remember } from "@moneymap/client/lib/remember";

// Gives the same object back until an account changes.
export const accountsKept = () =>
  remember((account: Records["account"]) => ({
    accounts: sortedAccounts(account),
    accountName: (id: string) => account.get(id)?.name ?? "",
  }));

// Kept per row, because writing thousands of amounts is too slow to do for every letter someone types.
export function searchTextsKept<R extends object>(textsOf: (row: R) => readonly string[]) {
  const known = new WeakMap<R, string>();
  return (row: R): string => {
    const before = known.get(row);
    if (before !== undefined) return before;
    const text = textsOf(row).join(" ");
    known.set(row, text);
    return text;
  };
}
