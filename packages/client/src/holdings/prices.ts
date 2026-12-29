import type { Edit, Records, SharePrice } from "../data/model";
import { priceEdit, pricesOf, type Share, shareKey } from "../data/prices";
import type { Holding } from "../data/reports";
import { e8Text, parseE8, priceText } from "../lib/shares";
import { numberError } from "../lib/typedNumber";

export interface PricePoint {
  id: string;
  date: string;
  text: string;
  // Where it's from.
  note: string;
  // One that someone typed in, which can be deleted.
  typed?: SharePrice;
}

export function priceHistory(
  share: Share & Pick<Holding, "priceFrom">,
  records: Records,
): PricePoint[] {
  const { symbol, exchange, currency, priceFrom } = share;
  const downloaded: PricePoint[] =
    priceFrom?.what === "market"
      ? [
          {
            id: "market",
            date: priceFrom.date,
            text: priceText(priceFrom.quoted, currency),
            note: "Yahoo Finance",
          },
        ]
      : [];
  const typed = pricesOf(share, records).map((p) => ({
    id: p.id,
    date: p.date,
    text: priceText(p.price, currency),
    note: "Typed in",
    typed: p,
  }));
  const trades = [...records.trade.values()]
    .filter(
      (t) =>
        t.symbol === symbol &&
        t.exchange === exchange &&
        t.price &&
        records.account.get(t.accountId)?.currency === currency,
    )
    .map((t) => ({
      id: t.id,
      date: t.date,
      text: priceText(t.price ?? 0, currency),
      note: t.side === "buy" ? "Bought" : "Sold",
    }));
  return [...downloaded, ...typed, ...trades];
}

// The day's prices in the form.
export interface TypedPrices {
  date: string;
  // By shareKey. One that's missing hasn't been changed.
  texts: Readonly<Record<string, string>>;
}

export function typedPrice(share: Share, { date, texts }: TypedPrices, records: Records): string {
  const saved = pricesOf(share, records).find((p) => p.date === date);
  return texts[shareKey(share)] ?? (saved ? e8Text(saved.price, 2) : "");
}

export interface PriceProblems {
  date?: string;
  // By shareKey.
  prices: Record<string, string>;
}

// Of several shares, those without a new price can be left empty.
export function readPrices(
  shares: readonly Share[],
  typed: TypedPrices,
  records: Records,
  today: string,
): { edits: Edit[] } | { problems: PriceProblems } {
  const problems: PriceProblems = { prices: {} };
  if (!typed.date || typed.date > today) problems.date = "Choose today or an earlier day.";
  const edits = shares.flatMap((share) => {
    const text = typedPrice(share, typed, records).trim();
    if (!text && shares.length > 1) return [];
    const price = parseE8(text);
    if (price?.size && !price.isNegative) {
      return priceEdit(share, typed.date, price.size, records) ?? [];
    }
    problems.prices[shareKey(share)] = text
      ? numberError(text, "Enter a price above 0.")
      : "Enter a price.";
    return [];
  });
  const isFine = !problems.date && !Object.keys(problems.prices).length;
  return isFine ? { edits } : { problems };
}
