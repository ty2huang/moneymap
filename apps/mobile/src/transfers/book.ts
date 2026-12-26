import type { HouseholdState } from "@moneymap/client/data/client";
import type { Account } from "@moneymap/client/data/model";
import type { Currency } from "@moneymap/client/lib/money";
import { remember } from "@moneymap/client/lib/remember";
import { makeRowBuilder, searchTexts, type TransferRow } from "@moneymap/client/transfers/rows";
import { accountsKept, searchTextsKept } from "../household/kept";
import { latestFirst } from "../lists/days";

export interface TransferData {
  // The latest first.
  rows: readonly TransferRow[];
  accounts: readonly Account[];
  home: Currency;
  // What a search looks through.
  searchText: (row: TransferRow) => string;
}

// The household's transfers. It gives the same object back until something in it changes.
export type TransferBook = (state: HouseholdState) => TransferData;

export function transferBook(): TransferBook {
  const buildRows = makeRowBuilder();
  const rowsOf = remember((...records: Parameters<typeof buildRows>) =>
    buildRows(...records).sort(latestFirst),
  );
  const accountsOf = accountsKept();
  const searchTextOf = remember((home: Currency) =>
    searchTextsKept((row: TransferRow) => searchTexts(row, home)),
  );
  const dataOf = remember(
    (rows: TransferRow[], { accounts }: ReturnType<typeof accountsOf>, home: Currency) => ({
      rows,
      accounts,
      home,
      searchText: searchTextOf(home),
    }),
  );
  return ({ records }) => {
    const home = records.householdSettings.values().next().value?.currency ?? "CAD";
    return dataOf(rowsOf(records.transfer, records.account), accountsOf(records.account), home);
  };
}
