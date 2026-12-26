import { groupOf } from "../data/accounts";
import type { Account, Side } from "../data/model";
import type { Security } from "../data/securities";
import type { Currency } from "../lib/money";
import { same } from "../lib/words";
import { type Stock, stockKey, type TradeRow } from "./rows";
import { isAtHome } from "./SecurityList";

export const SIDES: Record<Side, string> = { buy: "Buy", sell: "Sell" };
// The home server finds prices for shares on these, and on a few more in the US.
export const EXCHANGES = ["TSX", "TSXV", "NYSE", "NASDAQ", "NYSE Arca", "Cboe Canada", "CSE"];

export const isInvesting = (account: Account) => groupOf(account) === "investment";

// Each stock traded before, the latest first.
export function stocksIn(rows: readonly TradeRow[]): Stock[] {
  const latest = new Map<string, TradeRow>();
  for (const row of rows) {
    if (!row.symbol) continue;
    const key = stockKey(row);
    const was = latest.get(key);
    if (!was || row.date > was.date) latest.set(key, row);
  }
  return [...latest.values()].sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0));
}

// The listing that fits the account's currency comes before the same symbol elsewhere. The rest is as it was found.
export function inOrder(found: readonly Security[], text: string, currency: Currency): Security[] {
  const isBest = (x: Security) => same(x.symbol, text) && isAtHome(x, currency);
  return [...found.filter(isBest), ...found.filter((x) => !isBest(x))];
}

export const notASymbol = (text: string) =>
  `“${text}” isn’t a symbol. Use one such as XEQT or SHOP.`;

export const stockLabel = ({ symbol, exchange, isUnclear }: TradeRow) =>
  isUnclear ? `${symbol} ${exchange || "(exchange?)"}` : symbol;

export const titleOf = (row: TradeRow) =>
  `${row.side === "buy" ? "Bought" : "Sold"} ${row.symbol ? stockLabel(row) : "…"}`;
