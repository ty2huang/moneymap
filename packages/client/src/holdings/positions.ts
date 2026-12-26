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
export function notesOn(positions: readonly Position[], home: Currency): string[] {
  const unpriced = new Set(positions.filter((h) => h.price === null).map(stockKey)).size;
  return [
    positions.some(isDownloaded) && "Prices from Yahoo Finance",
    positions.some(({ currency }) => currency !== home) && `Values and gains in ${home}`,
    unpriced > 0 && `Without ${unpriced} that ${unpriced === 1 ? "has" : "have"} no price`,
  ].filter((note) => note !== false);
}

// Those with a value that couldn't be converted to the household's currency.
export const leftOutOf = (positions: readonly Position[]): Currency[] => [
  ...new Set(
    positions.filter((h) => h.value !== null && h.valueHome === null).map((h) => h.currency),
  ),
];

// Cents in the household's currency.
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

// One stock on one side, in every account that holds it.
export interface HeldStock extends Sums {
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

export const sumsOf = ({ valueHome: value, gainHome: gain }: Holding): Sums => ({
  value,
  gain,
  cost: value === null || gain === null ? null : Math.abs(value - gain),
});

// Without the ones that aren't known. Null if none are.
export function knownSums(list: readonly Holding[]): Sums {
  const all = list.map(sumsOf);
  const total = (key: keyof Sums) => {
    const known = all.flatMap((sums) => sums[key] ?? []);
    return known.length ? known.reduce((sum, cents) => sum + cents, 0) : null;
  };
  return { value: total("value"), gain: total("gain"), cost: total("cost") };
}

const isKnown = (of: (h: Holding) => number | null, list: readonly Holding[]) =>
  list.every((h) => of(h) !== null);

const sizeOf = ({ valueHome }: Holding) => Math.abs(valueHome ?? 0);

function stockOf(id: string, parts: Position[]): HeldStock | null {
  const [first] = parts;
  if (!first) return null;
  const shares = parts.reduce((sum, h) => sum + h.shares, 0);
  const paid = parts.reduce((sum, h) => sum + (h.shares / shares) * (h.averagePrice ?? 0), 0);
  const known = knownSums(parts);
  const isValued = isKnown((h) => h.valueHome, parts);
  const isGainKnown = isValued && isKnown((h) => h.gainHome, parts);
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
    averagePrice: isKnown((h) => h.averagePrice, parts) ? Math.round(paid) : null,
    value: isValued ? known.value : null,
    gain: isGainKnown ? known.gain : null,
    cost: isGainKnown ? known.cost : null,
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
