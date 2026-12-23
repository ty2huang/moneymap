import { type Household, saveEdits } from "../app/household";
import type { Edit, Records } from "../data/model";
import { type Currency, centsText, money } from "../lib/money";
import { remember } from "../lib/remember";
import { recordSheet, sheetSettings, sortedAccounts } from "../sheet/recordSheet";
import type { SheetData, SheetSource } from "../sheet/types";
import { isInvesting, type SheetContext, tradeColumns } from "./columns";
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
  const securities = new SecurityList(client);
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

  // Only shares whose exchange is known get prices, and people often type or paste just the symbol.
  async function addExchanges(ids: readonly string[]) {
    const lacking = () =>
      ids
        .flatMap((id) => client.store.getState().records.trade.get(id) ?? [])
        .filter(({ symbol, exchange }) => symbol && !exchange);
    for (const symbol of new Set(lacking().map((t) => t.symbol))) {
      if (!(await securities.lookUp(symbol))) continue;
      const { account } = client.store.getState().records;
      const edits = lacking().flatMap((t): Edit[] => {
        const currency = currencyOf(account, t.accountId);
        const exchange = t.symbol === symbol && securities.exchangeFor(symbol, currency, []);
        return exchange ? [{ op: "update", kind: "trade", id: t.id, patch: { exchange } }] : [];
      });
      await saveEdits(client, edits);
    }
  }
  let adding: Promise<void> = Promise.resolve();

  const sheet = recordSheet<TradeRow, TradePatch, TradeData>(
    household,
    "investments",
    "trade",
    read,
    (row, patch, records) => planEdit(row.isNew ? null : row.id, row, patch, records),
  );
  return {
    ...sheet,
    subscribe(onChange) {
      const stops = [sheet.subscribe(onChange), securities.names.subscribe(onChange)];
      return () => {
        for (const stop of stops) stop();
      };
    },
    edit(changes) {
      const edited = sheet.edit(changes);
      const typed = changes.filter(({ row, patch }) => patch.symbol && !row.isNew);
      const ids = [...edited.added, ...typed.map(({ row }) => row.id)];
      if (ids.length) adding = adding.then(() => addExchanges(ids));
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
