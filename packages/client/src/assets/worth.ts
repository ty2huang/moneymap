import { METHODS, valuesOf, worthOf } from "../data/assets";
import type { Asset, AssetValue, Records } from "../data/model";
import type { Balances } from "../data/reports";
import { type Currency, money } from "../lib/money";

// Null without an exchange rate, and undefined until the server has worked it out.
export type Owed = number | null | undefined;

export const owedOn = (loanId: string | null, balances: Balances["accounts"] | undefined): Owed =>
  loanId ? balances?.get(loanId)?.home : 0;

function sumOf(amounts: readonly Owed[]): Owed {
  let sum = 0;
  for (const cents of amounts) {
    if (cents == null) return cents;
    sum += cents;
  }
  return sum;
}

export const canHaveLoan = ({ type }: Pick<Asset, "type">) =>
  type === "realEstate" || type === "vehicle";

// Of the assets that aren't sold.
export function assetTotals(
  owned: readonly Asset[],
  records: Records,
  balances: Balances["accounts"] | undefined,
): { value: number; owed: Owed } {
  // A loan on two assets counts once.
  const loanIds = new Set(owned.flatMap((a) => a.loanId ?? []));
  return {
    value: owned.reduce((sum, a) => sum + (worthOf(a, records)?.value ?? 0), 0),
    owed: sumOf([...loanIds].map((id) => owedOn(id, balances))),
  };
}

// The part of an asset that's paid for.
export const equityShare = (value: number, owed: number) =>
  value ? Math.max(0, Math.min(1, (value - owed) / value)) : 0;

// The ones that are sold come last.
export const assetOrder =
  (records: Records) =>
  (a: Asset, b: Asset): number =>
    Number(Boolean(a.soldOn)) - Number(Boolean(b.soldOn)) ||
    (worthOf(b, records)?.value ?? 0) - (worthOf(a, records)?.value ?? 0) ||
    a.name.localeCompare(b.name);

export interface ValuePoint {
  id: string;
  date: string;
  text: string;
  // Where it's from.
  note: string;
  // One that can be deleted.
  saved?: AssetValue;
}

export function valueHistory(asset: Asset, records: Records, home: Currency): ValuePoint[] {
  const whole = (cents: number) => money(cents, home, { whole: true });
  const fixed = (note: string, date: string | null, cents: number | null): ValuePoint[] =>
    date && cents !== null ? [{ id: note, date, text: whole(cents), note }] : [];
  return [
    ...fixed("Sold", asset.soldOn, asset.soldPrice),
    ...valuesOf(asset.id, records).map((saved) => ({
      id: saved.id,
      date: saved.date,
      text: whole(saved.value),
      note: METHODS[saved.method],
      saved,
    })),
    ...fixed("Purchased", asset.purchasedOn, asset.purchasePrice),
  ];
}
