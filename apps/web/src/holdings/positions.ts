import type { Holding } from "../data/reports";
import { stockKey } from "../investments/rows";
import { groupBy } from "../lib/groupBy";
import type { Currency } from "../lib/money";

export interface Position extends Holding {
  currency: Currency;
}

// Cents in the household's currency.
export interface Sums {
  value: number | null;
  gain: number | null;
  // What was paid, or received for a short position.
  cost: number | null;
}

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
  // The largest first.
  parts: Position[];
}

export const sumsOf = ({ valueHome: value, gainHome: gain }: Holding): Sums => ({
  value,
  gain,
  cost: value === null || gain === null ? null : Math.abs(value - gain),
});

type Known = { [K in keyof Sums]: number };

// Without the ones that aren't known.
export function knownSums(list: readonly Holding[]): Known {
  const total: Known = { value: 0, gain: 0, cost: 0 };
  for (const { value, gain, cost } of list.map(sumsOf)) {
    total.value += value ?? 0;
    total.gain += gain ?? 0;
    total.cost += cost ?? 0;
  }
  return total;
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
