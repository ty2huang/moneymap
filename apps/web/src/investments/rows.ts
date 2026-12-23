import type { Records, Trade } from "../data/model";
import type { Currency } from "../lib/money";
import { worth } from "../lib/shares";

export interface TradeRow extends Trade {
  isNew?: boolean;
  currency: Currency;
}
export type TradePatch = Partial<Omit<Trade, "id">>;

export const NEW_ROW = "new";

// Unchanged rows stay the same objects, so only the others are drawn again.
export function makeRowBuilder() {
  let last = new Map<string, { of: Trade; row: TradeRow }>();
  return (trade: Records["trade"], account: Records["account"]): TradeRow[] => {
    const next: typeof last = new Map();
    for (const of of trade.values()) {
      const currency = account.get(of.accountId)?.currency ?? "CAD";
      const old = last.get(of.id);
      const isSame = old?.of === of && old.row.currency === currency;
      next.set(of.id, isSame ? old : { of, row: { ...of, currency } });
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

// Reads "TSX:XEQT" and "XEQT.TO". Without an exchange if the text doesn't say which.
export function readStock(text: string): { symbol: string; exchange?: string } {
  const plain = text.trim().toUpperCase();
  const [, exchange, symbol] = /^([^:]+):\s*(.+)$/.exec(plain) ?? [];
  if (exchange && symbol) return { symbol: symbol.replace(/\.TO$/, ""), exchange };
  if (/.\.TO$/.test(plain)) return { symbol: plain.slice(0, -3), exchange: "TSX" };
  return { symbol: plain };
}
