import { sortedAccounts } from "@moneymap/client/data/accounts";
import { canEditRecords } from "@moneymap/client/data/client";
import type { Records } from "@moneymap/client/data/model";
import { blankTrade } from "@moneymap/client/investments/form";
import { lookupsOf, withExchange } from "@moneymap/client/investments/lookups";
import {
  makeRowBuilder,
  REPORT_FILTERS,
  searchTexts,
  type TradePatch,
  type TradeRow,
} from "@moneymap/client/investments/rows";
import { planEdit } from "@moneymap/client/investments/rules";
import { isInvesting } from "@moneymap/client/investments/stocks";
import type { Currency } from "@moneymap/client/lib/money";
import { remember } from "@moneymap/client/lib/remember";
import type { Household } from "../app/household";
import { namedFilters } from "../sheet/filters";
import { recordSheet, sheetSettings } from "../sheet/recordSheet";
import type { SheetData, SheetSource } from "../sheet/types";
import { type SheetContext, tradeColumns } from "./columns";

export interface TradeData extends SheetData<TradeRow, TradePatch> {
  rows: TradeRow[];
  context: SheetContext;
}

export interface TradeSource extends SheetSource<TradeRow, TradePatch> {
  read: () => TradeData;
}

export function tradeSource(household: Household): TradeSource {
  const { client } = household;
  const { securities, finder } = lookupsOf(client);
  const rowsOf = remember(makeRowBuilder());
  const sheetOf = remember((account: Records["account"], home: Currency, canEdit: boolean) => {
    const householdAccounts = sortedAccounts(account);
    const accounts = householdAccounts.filter(isInvesting);
    const context: SheetContext = {
      accounts,
      accountName: (id) => account.get(id)?.name ?? "",
      getRows: () => read().rows,
      securities,
      home,
      canEdit,
    };
    return {
      canEdit,
      context,
      columns: tradeColumns(context, householdAccounts),
      hiddenFilters: namedFilters(REPORT_FILTERS, context.accountName),
      accountIds: accounts.filter((a) => !a.disabledOn).map((a) => a.id),
      makeBlank: (date: string, accountId: string) => blankTrade(account, date, accountId),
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
    const state = client.store.getState();
    const { records } = state;
    const { home, startFrom } = sheetSettings(records, "investments");
    const rows = rowsOf(records.trade, records.account, securities.names.getState());
    return dataOf(rows, sheetOf(records.account, home, canEditRecords(state)), startFrom);
  }

  const sheet = recordSheet<TradeRow, TradePatch, TradeData>(
    household,
    "investments",
    "trade",
    read,
    (row, patch, records) => planEdit(row.isNew ? null : row.id, row, patch, records),
  );
  // It can bring back a symbol whose exchange was never found.
  async function takeStep(step: () => Promise<void>) {
    const epoch = client.epoch;
    const before = client.store.getState().records.trade;
    await step();
    if (client.epoch !== epoch) return;
    const changed = [...client.store.getState().records.trade.values()].filter(
      (x) => before.get(x.id) !== x,
    );
    finder.find(changed.map(({ id }) => id));
  }

  return {
    ...sheet,
    undo: () => takeStep(sheet.undo),
    redo: () => takeStep(sheet.redo),
    subscribe(onChange) {
      const stops = [sheet.subscribe(onChange), securities.names.subscribe(onChange)];
      return () => {
        for (const stop of stops) stop();
      };
    },
    edit(changes) {
      const { account } = client.store.getState().records;
      const edited = sheet.edit(
        changes.map(({ row, patch }) => ({
          row,
          // A pasted row only has its account after its symbol.
          patch: withExchange(row, patch, read().rows, account, securities),
        })),
      );
      const typed = changes.filter(({ row, patch }) => patch.symbol && !row.isNew);
      finder.find([...edited.added, ...typed.map(({ row }) => row.id)]);
      return edited;
    },
    noun: "trade",
    accountColumn: "account",
    accountOf: (row) => row.accountId,
    open: () => false,

    copyOf({ date, side, accountId, symbol, exchange, shares, price, fee, description }) {
      return { date, side, accountId, symbol, exchange, shares, price, fee, description };
    },

    searchIn: (row) => searchTexts(row, read().context.accountName),
  };
}
