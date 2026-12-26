import { type CategoryBook, makeBook, sortInUse } from "@moneymap/client/categories/book";
import type { HouseholdState } from "@moneymap/client/data/client";
import type { Account } from "@moneymap/client/data/model";
import { remember } from "@moneymap/client/lib/remember";
import {
  makeRowBuilder,
  searchTexts,
  type TransactionRow,
} from "@moneymap/client/transactions/rows";
import { accountsKept, searchTextsKept } from "../household/kept";
import { latestFirst } from "../lists/days";

export interface TransactionData {
  // The latest first.
  rows: readonly TransactionRow[];
  categories: CategoryBook;
  accounts: readonly Account[];
  accountName: (id: string) => string;
  // What a search looks through.
  searchText: (row: TransactionRow) => string;
}

// The household's transactions with what they refer to. It gives the same object back until something in it changes.
export type TransactionBook = (state: HouseholdState) => TransactionData;

export function transactionBook(userId: string): TransactionBook {
  const buildRows = makeRowBuilder();
  const rowsOf = remember((...records: Parameters<typeof buildRows>) =>
    buildRows(...records).sort(latestFirst),
  );
  const categoriesOf = remember(makeBook);
  const accountsOf = accountsKept();
  const dataOf = remember(
    (
      rows: TransactionRow[],
      categories: CategoryBook,
      accounts: ReturnType<typeof accountsOf>,
    ) => ({ rows, categories, ...accounts }),
  );
  const searchTextOf = remember(
    (categories: CategoryBook, { accountName }: ReturnType<typeof accountsOf>) =>
      searchTextsKept((row: TransactionRow) => searchTexts(row, categories, accountName)),
  );
  const withSearch = remember(
    (data: ReturnType<typeof dataOf>, searchText: TransactionData["searchText"]) => ({
      ...data,
      searchText,
    }),
  );
  return ({ records }) => {
    const categories = categoriesOf(records.category, sortInUse(records, userId));
    const accounts = accountsOf(records.account);
    const rows = rowsOf(records.transaction, records.reimbursement, records.account);
    return withSearch(dataOf(rows, categories, accounts), searchTextOf(categories, accounts));
  };
}
