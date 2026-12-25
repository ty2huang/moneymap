import { sortedAccounts } from "@moneymap/client/data/accounts";
import type { HouseholdClient } from "@moneymap/client/data/client";
import type { Records } from "@moneymap/client/data/model";
import { type Currency, centsText, money } from "@moneymap/client/lib/money";
import { remember } from "@moneymap/client/lib/remember";
import type { Household } from "../app/household";
import { recordSheet, sheetSettings } from "../sheet/recordSheet";
import type { Change, SheetData, SheetSource } from "../sheet/types";
import { isInvesting, reportFilters, type SheetContext, tradeColumns } from "./columns";
import { ExchangeFinder } from "./ExchangeFinder";
import { cashChange, makeRowBuilder, NEW_ROW, type TradePatch, type TradeRow } from "./rows";
import { planEdit } from "./rules";
import { SecurityList } from "./SecurityList";

export interface TradeData extends SheetData<TradeRow, TradePatch> {
  rows: TradeRow[];
  context: SheetContext;
}

export interface TradeSource extends SheetSource<TradeRow, TradePatch> {
  read: () => TradeData;
}

const currencyOf = (account: Records["account"], accountId: string): Currency =>
  account.get(accountId)?.currency ?? "CAD";

// The home server runs one search at a time for each app, so everything here has to share these.
const lookups = new WeakMap<HouseholdClient, ReturnType<typeof newLookups>>();
function newLookups(client: HouseholdClient) {
  const securities = new SecurityList(client);
  return { securities, finder: new ExchangeFinder(client, securities) };
}
function lookupsOf(client: HouseholdClient) {
  const known = lookups.get(client) ?? newLookups(client);
  lookups.set(client, known);
  return known;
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
    currency: currencyOf(account, accountId),
    name: "",
    isUnclear: false,
  });

export function tradeSource(household: Household): TradeSource {
  const { client } = household;
  const { securities, finder } = lookupsOf(client);
  const rowsOf = remember(makeRowBuilder());
  const sheetOf = remember((account: Records["account"], home: Currency, canEdit: boolean) => {
    const accounts = sortedAccounts(account).filter(isInvesting);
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
    const { records, role } = client.store.getState();
    const { home, startFrom } = sheetSettings(records, "investments");
    const rows = rowsOf(records.trade, records.account, securities.names.getState());
    return dataOf(rows, sheetOf(records.account, home, role !== "viewer"), startFrom);
  }

  // The account counts, and a pasted row only has that after its symbol.
  function withExchange(change: Change<TradeRow, TradePatch>): Change<TradeRow, TradePatch> {
    const { row, patch } = change;
    if (!patch.symbol || patch.exchange) return change;
    const { records } = client.store.getState();
    const currency = currencyOf(records.account, patch.accountId ?? row.accountId);
    const exchange = securities.exchangeFor(patch.symbol, currency, read().rows);
    return { row, patch: { ...patch, exchange } };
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
    const before = client.store.getState().records.trade;
    await step();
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
      const edited = sheet.edit(changes.map(withExchange));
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

    searchIn(row) {
      const cents = cashChange(row);
      const amounts = cents === null ? [] : [money(cents, row.currency), centsText(cents)];
      const account = read().context.accountName(row.accountId);
      return [row.symbol, row.exchange, row.name, account, row.description, ...amounts];
    },
  };
}
