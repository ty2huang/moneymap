import type { Records } from "../data/model";
import { shareKey } from "../data/prices";
import type { Holding } from "../data/reports";
import { stockKey, unclearSymbols } from "../investments/rows";
import { daysSince, fmtDate } from "../lib/dates";
import { groupBy } from "../lib/groupBy";
import type { Currency } from "../lib/money";

export interface Position extends Holding {
  currency: Currency;
  // The household has traded its symbol on several exchanges, or its exchange isn't known.
  isUnclear: boolean;
}

// What's held in the accounts that are still in use.
export function positionsIn(
  holdings: readonly Holding[],
  { account, trade }: Pick<Records, "account" | "trade">,
): Position[] {
  const unclear = unclearSymbols(trade.values());
  return holdings.flatMap((h) => {
    const its = account.get(h.accountId);
    if (!its || its.disabledOn) return [];
    return { ...h, currency: its.currency, isUnclear: unclear.has(h.symbol) };
  });
}

// Each stock once, by symbol.
export const stocksIn = (positions: readonly Position[]): Position[] =>
  [...new Map(positions.map((h) => [shareKey(h), h])).values()].sort((a, b) =>
    a.symbol.localeCompare(b.symbol),
  );

// What to know about the amounts.
export function notesOn(positions: readonly Position[]): string[] {
  const unpriced = new Set(positions.filter((h) => h.price === null).map(stockKey)).size;
  return [
    positions.some(isDownloaded) && "Prices from Yahoo Finance",
    unpriced > 0 && `Without ${unpriced} that ${unpriced === 1 ? "has" : "have"} no price`,
  ].filter((note) => note !== false);
}

// Those with a value that couldn't be converted to the household's currency.
export const leftOutOf = (positions: readonly Position[]): Currency[] => [
  ...new Set(
    positions.filter((h) => h.value !== null && h.valueHome === null).map((h) => h.currency),
  ),
];

// Cents, all in one currency.
export interface Sums {
  value: number | null;
  gain: number | null;
  // What was paid, or received for a short position.
  cost: number | null;
}

const RECENT_DAYS = 7;

// Whether the price comes by itself, so nobody has to type it in. A long weekend or a halt can leave it a few days old.
export const isDownloaded = ({ priceFrom }: Pick<Holding, "priceFrom">) =>
  priceFrom?.what === "market" && daysSince(priceFrom.date) <= RECENT_DAYS;

// One stock on one side, in every account that holds it. Its sums are in the household's currency.
export interface HeldStock extends Sums {
  own: Sums;
  id: string;
  symbol: string;
  exchange: string;
  name: string;
  currency: Currency;
  shares: number;
  averagePrice: number | null;
  price: number | null;
  priceFrom: Holding["priceFrom"];
  isUnclear: boolean;
  // The largest first.
  parts: Position[];
}

const withCost = (value: number | null, gain: number | null): Sums => ({
  value,
  gain,
  cost: value === null || gain === null ? null : Math.abs(value - gain),
});

// In the household's currency.
export const sumsOf = (h: Holding): Sums => withCost(h.valueHome, h.gainHome);
// In its account's currency, which is known without an exchange rate too.
export const ownSumsOf = (h: Holding): Sums => withCost(h.value, h.gain);

// Without the ones that aren't known. Null if none are.
export function knownSums(list: readonly Holding[], of = sumsOf): Sums {
  const all = list.map(of);
  const total = (key: keyof Sums) => {
    const known = all.flatMap((sums) => sums[key] ?? []);
    return known.length ? known.reduce((sum, cents) => sum + cents, 0) : null;
  };
  return { value: total("value"), gain: total("gain"), cost: total("cost") };
}

// Null if any isn't known.
function wholeSums(list: readonly Holding[], of: typeof sumsOf): Sums {
  const all = list.map(of);
  const { value, gain, cost } = knownSums(list, of);
  const isValued = all.every((sums) => sums.value !== null);
  const isGainKnown = isValued && all.every((sums) => sums.gain !== null);
  return {
    value: isValued ? value : null,
    gain: isGainKnown ? gain : null,
    cost: isGainKnown ? cost : null,
  };
}

export interface CurrencySums extends Sums {
  currency: Currency;
}

// What's known of each currency in itself, with the household's first.
export const sumsByCurrency = (positions: readonly Position[], home: Currency): CurrencySums[] =>
  [...groupBy(positions, ({ currency }) => currency)]
    .map(([currency, list]) => ({ currency, ...knownSums(list, ownSumsOf) }))
    .sort((a, b) => Number(b.currency === home) - Number(a.currency === home));

const sizeOf = ({ valueHome }: Holding) => Math.abs(valueHome ?? 0);

function stockOf(id: string, parts: Position[]): HeldStock | null {
  const [first] = parts;
  if (!first) return null;
  const shares = parts.reduce((sum, h) => sum + h.shares, 0);
  const paid = parts.reduce((sum, h) => sum + (h.shares / shares) * (h.averagePrice ?? 0), 0);
  return {
    id,
    symbol: first.symbol,
    exchange: first.exchange,
    name: first.name,
    currency: first.currency,
    price: first.price,
    priceFrom: first.priceFrom,
    isUnclear: first.isUnclear,
    shares,
    averagePrice: parts.every((h) => h.averagePrice !== null) ? Math.round(paid) : null,
    ...wholeSums(parts, sumsOf),
    own: wholeSums(parts, ownSumsOf),
    parts: [...parts].sort((a, b) => sizeOf(b) - sizeOf(a)),
  };
}

// The largest first.
export function byStock(positions: readonly Position[]): HeldStock[] {
  const groups = groupBy(positions, (h) =>
    [h.shares < 0 ? "short" : "long", stockKey(h), h.currency].join(" "),
  );
  return [...groups]
    .flatMap(([id, parts]) => stockOf(id, parts) ?? [])
    .sort((a, b) => Math.abs(b.value ?? 0) - Math.abs(a.value ?? 0));
}

// Something about its trades that makes its amounts wrong.
export function gapIn(
  { parts, averagePrice }: HeldStock,
  accountName: (h: Holding) => string,
): { label: string; text: string } | null {
  const missing = parts.filter((h) => h.isMissingTrades).map(accountName);
  if (missing.length) {
    return {
      label: "Missing a purchase?",
      text: `${missing.join(" and ")} can’t sell shares short, so more was sold than its trades show it had.`,
    };
  }
  return averagePrice === null
    ? { label: "Missing a price", text: "One of its trades has no share price." }
    : null;
}

// Where its price is from.
export function priceSource(stock: Pick<Holding, "priceFrom">): string {
  const { priceFrom } = stock;
  if (!priceFrom) return "There’s no price yet.";
  const day = fmtDate(priceFrom.date);
  if (priceFrom.what === "typed") return `Typed in for ${day}.`;
  if (priceFrom.what === "trade") {
    return `No current price. This is from the last trade, on ${day}.`;
  }
  return isDownloaded(stock)
    ? `From Yahoo Finance, for ${day}.`
    : `No current price. This is from Yahoo Finance, for ${day}.`;
}
