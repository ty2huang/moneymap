import { type CategoryBook, makeBook, sortInUse } from "@moneymap/client/categories/book";
import { sortedAccounts } from "@moneymap/client/data/accounts";
import type { HouseholdState } from "@moneymap/client/data/client";
import type { Account, Records } from "@moneymap/client/data/model";
import { remember } from "@moneymap/client/lib/remember";
import { makeRowBuilder, type TransactionRow } from "@moneymap/client/transactions/rows";

export interface TransactionData {
  // The latest first.
  rows: readonly TransactionRow[];
  categories: CategoryBook;
  accounts: readonly Account[];
  accountName: (id: string) => string;
}

// The household's transactions with what they refer to. It gives the same object back until something in it changes.
export type TransactionBook = (state: HouseholdState) => TransactionData;

const latestFirst = (a: TransactionRow, b: TransactionRow) =>
  // Ids are UUIDv7, so comparing them puts rows in the order they were added.
  a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1;

export function transactionBook(userId: string): TransactionBook {
  const buildRows = makeRowBuilder();
  const rowsOf = remember((...records: Parameters<typeof buildRows>) =>
    buildRows(...records).sort(latestFirst),
  );
  const categoriesOf = remember(makeBook);
  const accountsOf = remember((account: Records["account"]) => ({
    accounts: sortedAccounts(account),
    accountName: (id: string) => account.get(id)?.name ?? "",
  }));
  const dataOf = remember(
    (
      rows: TransactionRow[],
      categories: CategoryBook,
      accounts: ReturnType<typeof accountsOf>,
    ): TransactionData => ({ rows, categories, ...accounts }),
  );
  return ({ records }) =>
    dataOf(
      rowsOf(records.transaction, records.reimbursement, records.account),
      categoriesOf(records.category, sortInUse(records, userId)),
      accountsOf(records.account),
    );
}
