import type { Records, Trade } from "../data/model";
import type { ReportFilters } from "../lib/filters";
import { type Currency, centsText, money, type Total } from "../lib/money";
import { worth } from "../lib/shares";

export interface TradeRow extends Trade {
  isNew?: boolean;
  currency: Currency;
  // Of the company or fund. Empty if it's not known.
  name: string;
  // Its exchange has to be beside the symbol: the household has traded it on more than one, or this one isn't known.
  isUnclear: boolean;
}
export type TradePatch = Partial<Omit<Trade, "id">>;

export const NEW_ROW = "new";

// Unchanged rows stay the same objects, so only the others are drawn again.
export function makeRowBuilder() {
  let last = new Map<string, { of: Trade; row: TradeRow }>();
  return (
    trade: Records["trade"],
    account: Records["account"],
    names: ReadonlyMap<string, string>,
  ): TradeRow[] => {
    const next: typeof last = new Map();
    const unclear = unclearSymbols(trade.values());
    for (const of of trade.values()) {
      const currency = account.get(of.accountId)?.currency ?? "CAD";
      const name = names.get(stockKey(of)) ?? "";
      const isUnclear = unclear.has(of.symbol);
      const old = last.get(of.id);
      const isSame =
        old?.of === of &&
        old.row.currency === currency &&
        old.row.name === name &&
        old.row.isUnclear === isUnclear;
      next.set(of.id, isSame ? old : { of, row: { ...of, currency, name, isUnclear } });
    }
    last = next;
    return [...next.values()].map((x) => x.row);
  };
}

type Amounts = Pick<Trade, "side" | "shares" | "price" | "fee">;

// Shares from a split or a stock dividend, which cost nothing.
export const isSplit = ({ price }: Pick<Trade, "price">) => price === 0;

// Cents that left the account's cash, after the fee, or came into it. Null if it's not known.
export function cashChange({ side, shares, price, fee }: Amounts): number | null {
  if (shares === null || price === null) return null;
  const traded = worth(shares, price);
  return side === "buy" ? -(traded + fee) : traded - fee;
}

const countsIf = (isIn: (row: TradeRow) => boolean) => (row: TradeRow) =>
  isComplete(row) && isIn(row) ? [row.accountId] : [];

export const REPORT_FILTERS = {
  feePayer: { label: "Fee paid from", accountsOf: countsIf(({ fee }) => fee !== 0) },
  tradedIn: {
    label: "Bought or sold in",
    accountsOf: countsIf((row) => Boolean(cashChange(row))),
  },
} satisfies ReportFilters<TradeRow>;

// Reports leave out a trade until it has all three.
export const isComplete = ({ symbol, shares, price }: Pick<Trade, "symbol" | "shares" | "price">) =>
  symbol !== "" && shares !== null && price !== null;

// The same symbol can be another company on another exchange.
export type Stock = Pick<Trade, "symbol" | "exchange">;

// Such as "TSX:XEQT", which can also be typed.
export const stockKey = ({ symbol, exchange }: Stock) =>
  exchange ? `${exchange}:${symbol}` : symbol;
export const isSameStock = (a: Stock, b: Stock) =>
  a.symbol === b.symbol && a.exchange === b.exchange;

// The symbols that need their exchange beside them.
export function unclearSymbols(trades: Iterable<Stock>): ReadonlySet<string> {
  const exchanges = new Map<string, string>();
  const unclear = new Set<string>();
  for (const { symbol, exchange } of trades) {
    if (!symbol) continue;
    if (!exchange || (exchanges.get(symbol) ?? exchange) !== exchange) unclear.add(symbol);
    exchanges.set(symbol, exchange);
  }
  return unclear;
}

// Yahoo Finance writes RCI-B, BCE-PA and ENB-PFA for what brokers write as RCI.B, BCE.PR.A and ENB.PF.A. The home server writes
// them like brokers.
const dotted = (symbol: string) =>
  symbol
    .replace(/-PF([A-Z])$/, ".PF.$1")
    .replace(/-P([A-Z])$/, ".PR.$1")
    .replace(/-([A-Z]{1,2})$/, ".$1");

// Reads "TSX:XEQT", and symbols the way Yahoo Finance writes them: "XEQT.TO" and "RCI-B.TO". Without an exchange if the
// text doesn't say which.
export function readStock(text: string): { symbol: string; exchange?: string } {
  const plain = text.trim().toUpperCase();
  const [, exchange, symbol] = /^([^:]+):\s*(.+)$/.exec(plain) ?? [];
  if (exchange && symbol) return { symbol: dotted(symbol.replace(/\.TO$/, "")), exchange };
  const [, own, suffix] = /^(.+)\.(TO|V)$/.exec(plain) ?? [];
  if (!own) return { symbol: dotted(plain) };
  return { symbol: dotted(own), exchange: suffix === "TO" ? "TSX" : "TSXV" };
}

// What a search looks through.
export function searchTexts(row: TradeRow, accountName: (id: string) => string): string[] {
  const cents = cashChange(row);
  return [
    row.symbol,
    row.exchange,
    row.name,
    accountName(row.accountId),
    row.description,
    ...(cents === null ? [] : [money(cents, row.currency), centsText(cents)]),
  ];
}

export function totalsOf(rows: readonly TradeRow[]): Total[] {
  const each = (cents: (row: TradeRow) => number) =>
    rows.map((row) => ({ cents: cents(row), currency: row.currency }));
  const traded = (side: TradeRow["side"]) =>
    each((row) => (row.side === side ? Math.abs(cashChange(row) ?? 0) : 0));
  return [
    { label: "Bought", amounts: traded("buy") },
    { label: "Sold", amounts: traded("sell") },
    ...(rows.some(({ fee }) => fee) ? [{ label: "Fees", amounts: each(({ fee }) => fee) }] : []),
  ];
}
