import type { Holding } from "@moneymap/client/data/reports";
import { stockKey } from "@moneymap/client/investments/rows";
import { daysSince } from "@moneymap/client/lib/dates";
import { groupBy } from "@moneymap/client/lib/groupBy";
import type { Currency } from "@moneymap/client/lib/money";

export interface Position extends Holding {
  currency: Currency;
  // The household has traded its symbol on several exchanges, or its exchange isn't known.
  isUnclear: boolean;
}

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
