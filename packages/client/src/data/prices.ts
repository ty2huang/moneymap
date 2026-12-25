import { uuidv7 } from "../lib/uuid";
import type { Edit, Records, SharePrice } from "./model";

// Prices belong to a share, whichever accounts hold it.
export type Share = Pick<SharePrice, "symbol" | "exchange" | "currency">;

export const shareKey = ({ symbol, exchange, currency }: Share) =>
  [symbol, exchange, currency].join("\n");

// The latest first.
export function pricesOf(share: Share, { sharePrice }: Records): SharePrice[] {
  const key = shareKey(share);
  return [...sharePrice.values()]
    .filter((p) => shareKey(p) === key)
    .sort((a, b) => (a.date < b.date ? 1 : -1));
}

// Replaces the price for that day, if there is one.
export function priceEdit(
  { symbol, exchange, currency }: Share,
  date: string,
  price: number,
  records: Records,
): Edit | null {
  const saved = pricesOf({ symbol, exchange, currency }, records).find((p) => p.date === date);
  if (saved?.price === price) return null;
  if (saved) return { op: "update", kind: "sharePrice", id: saved.id, patch: { price } };
  const id = uuidv7();
  const record = { id, symbol, exchange, currency, date, price };
  return { op: "create", kind: "sharePrice", id, record };
}
