import type { HeldStock } from "@moneymap/client/holdings/positions";

export const SORTS = {
  size: "Largest first",
  gain: "Highest gain first",
  name: "By name",
};
export type HoldingSort = keyof typeof SORTS;

export interface HoldingView {
  accountId: string | null;
  sort: HoldingSort;
}
export const wholeHoldingView: HoldingView = { accountId: null, sort: "size" };

export const nameOf = ({ name, symbol }: Pick<HeldStock, "name" | "symbol">) => name || symbol;

// They come with the largest first.
export function sorted(stocks: readonly HeldStock[], sort: HoldingSort): HeldStock[] {
  if (sort === "name") {
    return [...stocks].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
  }
  if (sort === "gain") {
    const gain = (stock: HeldStock) => stock.gain ?? Number.NEGATIVE_INFINITY;
    // Not a subtraction, which isn't a number for two that aren't known.
    return [...stocks].sort((a, b) => (gain(a) < gain(b) ? 1 : gain(a) > gain(b) ? -1 : 0));
  }
  return [...stocks];
}
