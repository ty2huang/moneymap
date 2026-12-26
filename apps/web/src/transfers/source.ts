import { sortedAccounts } from "@moneymap/client/data/accounts";
import type { Records } from "@moneymap/client/data/model";
import { type Currency, centsText, money } from "@moneymap/client/lib/money";
import { remember } from "@moneymap/client/lib/remember";
import { blankTransfer } from "@moneymap/client/transfers/form";
import {
  ELSEWHERE,
  makeRowBuilder,
  receivedIn,
  sentIn,
  type TransferPatch,
  type TransferRow,
} from "@moneymap/client/transfers/rows";
import { planEdit } from "@moneymap/client/transfers/rules";
import type { Household } from "../app/household";
import { recordSheet, sheetSettings } from "../sheet/recordSheet";
import type { SheetData, SheetSource } from "../sheet/types";
import { feePayerFilter, ownAccountFilter, type SheetContext, transferColumns } from "./columns";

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
        hiddenFilters: [ownAccountFilter(accounts), feePayerFilter(accounts)],
        accountIds: accounts.filter((a) => !a.disabledOn).map((a) => a.id),
        makeBlank: (date: string, accountId: string) => blankTransfer(account, date, accountId),
      };
    },
  );

  function read(): TransferData {
    const { records, role } = household.client.store.getState();
    const { home, startFrom } = sheetSettings(records, "transfers");
    const rows = rowsOf(records.transfer, records.account);
    return dataOf(rows, records.account, home, startFrom, role !== "viewer");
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

    searchIn(row) {
      const { home } = read().context;
      const amounts = [
        ...(row.sent === null ? [] : [money(row.sent, sentIn(row, home)), centsText(row.sent)]),
        ...(row.received === null
          ? []
          : [money(row.received, receivedIn(row, home)), centsText(row.received)]),
      ];
      return [row.from?.name ?? ELSEWHERE, row.to?.name ?? ELSEWHERE, row.description, ...amounts];
    },
  };
}
