import type { HouseholdState } from "@moneymap/client/data/client";
import type { Account } from "@moneymap/client/data/model";
import { cashChange, makeRowBuilder, type TradeRow } from "@moneymap/client/investments/rows";
import { isInvesting } from "@moneymap/client/investments/stocks";
import { centsText, money } from "@moneymap/client/lib/money";
import { remember } from "@moneymap/client/lib/remember";
import { accountsKept, searchTextsKept } from "../household/kept";
import { latestFirst } from "../lists/days";

export interface TradeData {
  // The latest first.
  rows: readonly TradeRow[];
  // Investment accounts only.
  accounts: readonly Account[];
  accountName: (id: string) => string;
  // What a search looks through.
  searchText: (row: TradeRow) => string;
}

// The household's trades, with the names of what was traded. It gives the same object back until something in it changes.
export type TradeBook = (
  state: HouseholdState,
  // By stockKey.
  names: ReadonlyMap<string, string>,
) => TradeData;

function searchTexts(row: TradeRow, accountName: TradeData["accountName"]): string[] {
  const cents = cashChange(row);
  const amounts = cents === null ? [] : [money(cents, row.currency), centsText(cents)];
  return [
    row.symbol,
    row.exchange,
    row.name,
    accountName(row.accountId),
    row.description,
    ...amounts,
  ];
}

export function tradeBook(): TradeBook {
  const buildRows = makeRowBuilder();
  const rowsOf = remember((...records: Parameters<typeof buildRows>) =>
    buildRows(...records).sort(latestFirst),
  );
  const accountsOf = accountsKept();
  const dataOf = remember(
    (rows: TradeRow[], { accounts, accountName }: ReturnType<typeof accountsOf>): TradeData => ({
      rows,
      accounts: accounts.filter(isInvesting),
      accountName,
      searchText: searchTextsKept((row: TradeRow) => searchTexts(row, accountName)),
    }),
  );
  return ({ records }, names) =>
    dataOf(rowsOf(records.trade, records.account, names), accountsOf(records.account));
}
