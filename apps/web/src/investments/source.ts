import type { Household } from "../app/household";
import type { Records } from "../data/model";
import { type Currency, centsText, money } from "../lib/money";
import { remember } from "../lib/remember";
import { recordSheet, sheetSettings, sortedAccounts } from "../sheet/recordSheet";
import type { SheetData, SheetSource } from "../sheet/types";
import { isInvesting, reportFilters, type SheetContext, tradeColumns } from "./columns";
import { cashChange, makeRowBuilder, NEW_ROW, type TradePatch, type TradeRow } from "./rows";
import { planEdit } from "./rules";

export interface TradeData extends SheetData<TradeRow, TradePatch> {
  rows: TradeRow[];
  context: SheetContext;
}

export interface TradeSource extends SheetSource<TradeRow, TradePatch> {
  read: () => TradeData;
}

const blankIn =
  (account: Records["account"]) =>
  (date: string, accountId: string): TradeRow => ({
    id: NEW_ROW,
    isNew: true,
    date,
    side: "buy",
    accountId,
    symbol: "",
    exchange: "",
    shares: null,
    price: null,
    fee: 0,
    description: "",
    currency: account.get(accountId)?.currency ?? "CAD",
  });

export function tradeSource(household: Household): TradeSource {
  const rowsOf = remember(makeRowBuilder());
  const sheetOf = remember((account: Records["account"], home: Currency, canEdit: boolean) => {
    const accounts = sortedAccounts(account).filter(isInvesting);
    const context: SheetContext = {
      accounts,
      accountName: (id) => account.get(id)?.name ?? "",
      getRows: () => read().rows,
      home,
      canEdit,
    };
    return {
      canEdit,
      context,
      columns: tradeColumns(context),
      hiddenFilters: reportFilters(context.accountName),
      accountIds: accounts.filter((a) => !a.disabledOn).map((a) => a.id),
      makeBlank: blankIn(account),
    };
  });
  const dataOf = remember(
    (rows: TradeRow[], sheet: ReturnType<typeof sheetOf>, startFrom: string | null): TradeData => ({
      ...sheet,
      rows,
      startFrom,
    }),
  );

  function read(): TradeData {
    const { records, role } = household.client.store.getState();
    const { home, startFrom } = sheetSettings(records, "investments");
    const rows = rowsOf(records.trade, records.account);
    return dataOf(rows, sheetOf(records.account, home, role !== "viewer"), startFrom);
  }

  return {
    ...recordSheet(household, "investments", "trade", read, (row, patch, records) =>
      planEdit(row.isNew ? null : row.id, row, patch, records),
    ),
    noun: "trade",
    accountColumn: "account",
    accountOf: (row) => row.accountId,
    open: () => false,

    copyOf({ date, side, accountId, symbol, exchange, shares, price, fee, description }) {
      return { date, side, accountId, symbol, exchange, shares, price, fee, description };
    },

    searchIn(row) {
      const cents = cashChange(row);
      const amounts = cents === null ? [] : [money(cents, row.currency), centsText(cents)];
      const account = read().context.accountName(row.accountId);
      return [row.symbol, row.exchange, account, row.description, ...amounts];
    },
  };
}
