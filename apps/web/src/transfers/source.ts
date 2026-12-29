import { sortedAccounts } from "@moneymap/client/data/accounts";
import { canEditRecords } from "@moneymap/client/data/client";
import type { Records } from "@moneymap/client/data/model";
import type { Currency } from "@moneymap/client/lib/money";
import { remember } from "@moneymap/client/lib/remember";
import { blankTransfer } from "@moneymap/client/transfers/form";
import {
  makeRowBuilder,
  REPORT_FILTERS,
  searchTexts,
  type TransferPatch,
  type TransferRow,
} from "@moneymap/client/transfers/rows";
import { planEdit } from "@moneymap/client/transfers/rules";
import type { Household } from "../app/household";
import { namedFilters } from "../sheet/filters";
import { recordSheet, sheetSettings } from "../sheet/recordSheet";
import type { SheetData, SheetSource } from "../sheet/types";
import { nameIn, ownAccountFilter, type SheetContext, transferColumns } from "./columns";

export interface TransferData extends SheetData<TransferRow, TransferPatch> {
  rows: TransferRow[];
  context: SheetContext;
}

export interface TransferSource extends SheetSource<TransferRow, TransferPatch> {
  read: () => TransferData;
}

export function transferSource(household: Household): TransferSource {
  const rowsOf = remember(makeRowBuilder());
  const dataOf = remember(
    (
      rows: TransferRow[],
      account: Records["account"],
      home: Currency,
      startFrom: string | null,
      canEdit: boolean,
    ): TransferData => {
      const accounts = sortedAccounts(account);
      const context: SheetContext = { accounts, home, canEdit };
      return {
        rows,
        canEdit,
        startFrom,
        context,
        columns: transferColumns(context),
        hiddenFilters: [
          ownAccountFilter(accounts),
          ...namedFilters(REPORT_FILTERS, nameIn(accounts)),
        ],
        accountIds: accounts.filter((a) => !a.disabledOn).map((a) => a.id),
        makeBlank: (date: string, accountId: string) => blankTransfer(account, date, accountId),
      };
    },
  );

  function read(): TransferData {
    const state = household.client.store.getState();
    const { records } = state;
    const { home, startFrom } = sheetSettings(records, "transfers");
    const rows = rowsOf(records.transfer, records.account);
    return dataOf(rows, records.account, home, startFrom, canEditRecords(state));
  }

  return {
    ...recordSheet(household, "transfers", "transfer", read, (row, patch, records) =>
      planEdit(row.isNew ? null : row.id, row, patch, records),
    ),
    noun: "transfer",
    accountColumn: "from",
    accountOf: (row) => row.fromId ?? "",
    open: () => false,

    copyOf({ date, receivedOn, fromId, toId, sent, received, description }) {
      return { date, receivedOn, fromId, toId, sent, received, description };
    },

    searchIn: (row) => searchTexts(row, read().context.home),
  };
}
