import { makeBook, sortInUse } from "@moneymap/client/categories/book";
import { sortedAccounts } from "@moneymap/client/data/accounts";
import { canEditRecords } from "@moneymap/client/data/client";
import type { CategorySuggestion, Records, Transaction } from "@moneymap/client/data/model";
import type { Currency } from "@moneymap/client/lib/money";
import { remember } from "@moneymap/client/lib/remember";
import { categorySuggester, type SuggestCategory } from "@moneymap/client/transactions/payees";
import {
  blankTransaction,
  makeRowBuilder,
  searchTexts,
  type TransactionPatch,
  type TransactionRow,
} from "@moneymap/client/transactions/rows";
import { planEdit } from "@moneymap/client/transactions/rules";
import type { Household } from "../app/household";
import { recordSheet, sheetSettings } from "../sheet/recordSheet";
import type { SheetData, SheetSource } from "../sheet/types";
import { toast } from "../ui/toast";
import { categoryIdFilter, type SheetContext, transactionColumns, unsortedFilter } from "./columns";

export interface TransactionData extends SheetData<TransactionRow, TransactionPatch> {
  rows: TransactionRow[];
  context: SheetContext;
  home: Currency;
  reimbursement: Records["reimbursement"];
}

export interface TransactionSource extends SheetSource<TransactionRow, TransactionPatch> {
  read: () => TransactionData;
}

function copyOf(row: Transaction): TransactionPatch {
  const { date, type, accountId, amount, payee, categoryId, description } = row;
  return { date, type, accountId, amount, payee, categoryId, description };
}

export function transactionSource(
  household: Household,
  openLinks: (id: string) => void,
): TransactionSource {
  const { client, me } = household;
  const rowsOf = remember(makeRowBuilder());
  const bookOf = remember(makeBook);
  const accountsOf = remember((account: Records["account"]) => {
    const accounts = sortedAccounts(account);
    return {
      accounts,
      accountName: (id: string) => account.get(id)?.name ?? "",
      accountIds: accounts.filter((a) => !a.disabledOn).map((a) => a.id),
      makeBlank: (date: string, accountId: string) =>
        blankTransaction(date, accountId, account.get(accountId)?.currency ?? "CAD"),
    };
  });
  const suggesterOf = remember(categorySuggester);
  const sheetOf = remember(
    (
      book: ReturnType<typeof makeBook>,
      { accounts, accountName }: ReturnType<typeof accountsOf>,
      suggestBy: CategorySuggestion,
      canEdit: boolean,
    ) => {
      const getRows = () => read().rows;
      const suggestCategory: SuggestCategory = (...about) =>
        suggesterOf(getRows(), book, suggestBy)(...about);
      const context: SheetContext = {
        book,
        accounts,
        accountName,
        getRows,
        suggestCategory,
        canEdit,
        openLinks,
      };
      return {
        context,
        columns: transactionColumns(context),
        hiddenFilters: [categoryIdFilter(book), unsortedFilter(book)],
      };
    },
  );
  const dataOf = remember(
    (
      rows: TransactionRow[],
      accounts: ReturnType<typeof accountsOf>,
      sheet: ReturnType<typeof sheetOf>,
      home: Currency,
      startFrom: string | null,
      reimbursement: Records["reimbursement"],
      canEdit: boolean,
    ): TransactionData => {
      return {
        rows,
        canEdit,
        reimbursement,
        columns: sheet.columns,
        hiddenFilters: sheet.hiddenFilters,
        context: sheet.context,
        accountIds: accounts.accountIds,
        makeBlank: accounts.makeBlank,
        home,
        startFrom,
      };
    },
  );

  function read(): TransactionData {
    const state = client.store.getState();
    const { records } = state;
    const { transaction, reimbursement, account, category } = records;
    const { home, startFrom, suggestBy } = sheetSettings(records, "transactions");
    const canEdit = canEditRecords(state);
    const accounts = accountsOf(account);
    return dataOf(
      rowsOf(transaction, reimbursement, account),
      accounts,
      sheetOf(bookOf(category, sortInUse(records, me.userId)), accounts, suggestBy, canEdit),
      home,
      startFrom,
      reimbursement,
      canEdit,
    );
  }

  return {
    ...recordSheet(household, "transactions", "transaction", read, (row, patch, records) =>
      planEdit(row.isNew ? null : row.id, row, patch, records),
    ),
    noun: "transaction",
    accountColumn: "account",
    accountOf: (row) => row.accountId,
    copyOf,

    searchIn(row) {
      const { book, accountName } = read().context;
      return searchTexts(row, book, accountName);
    },

    open(row, key, typed) {
      const isIncome = row.type === "income" && Boolean(row.amount);
      const canOpen = read().canEdit || row.linked > 0;
      if (key !== "reimbursable" || !isIncome || !canOpen) return false;
      if (typed === undefined) openLinks(row.id);
      else {
        toast(
          "Only expenses can be reimbursable. Press Enter to link this income to what it pays back.",
          "info",
        );
      }
      return true;
    },
  };
}
