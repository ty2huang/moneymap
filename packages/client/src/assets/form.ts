import type { Asset, AssetType, AssetValue, ValuationMethod } from "../data/model";
import { fmtDate } from "../lib/dates";
import { centsText, parseMoney } from "../lib/money";

export type AssetValues = Omit<Asset, "id" | "soldOn" | "soldPrice">;
export type NewValue = Pick<AssetValue, "date" | "value" | "method">;

// What's typed in the form for an asset's value.
export interface ValueFields {
  value: string;
  valuedOn: string;
  method: ValuationMethod;
}
export interface AssetFields extends ValueFields {
  name: string;
  type: AssetType;
  // Empty for joint.
  ownerId: string;
  purchasedOn: string;
  purchasePrice: string;
  // Empty for none.
  loanId: string;
  notes: string;
}

export const blankValue = (today: string, method: ValuationMethod = "estimate"): ValueFields => ({
  value: "",
  valuedOn: today,
  // What it was bought for says nothing of how it's valued now.
  method: method === "purchasePrice" ? "estimate" : method,
});

export const fieldsOf = (asset: Asset | null, today: string): AssetFields => ({
  name: asset?.name ?? "",
  type: asset?.type ?? "realEstate",
  ownerId: asset?.ownerId ?? "",
  purchasedOn: asset?.purchasedOn ?? "",
  purchasePrice: asset?.purchasePrice == null ? "" : centsText(asset.purchasePrice),
  loanId: asset?.loanId ?? "",
  notes: asset?.notes ?? "",
  ...blankValue(today),
});

type ValueProblems = Partial<Record<"value" | "valuedOn", string>>;
export type AssetProblems = ValueProblems &
  Partial<Record<"name" | "purchasedOn" | "purchasePrice", string>>;

const NOT_IN_FUTURE = "Pick a date that isn’t in the future.";

// Null if it isn't an amount from 0 up.
function readAmount(text: string): number | null {
  const cents = parseMoney(text)?.cents;
  return cents === undefined || cents < 0 ? null : cents;
}

export function readValue(
  { value: text, valuedOn, method }: ValueFields,
  today: string,
): { now: NewValue } | { problems: ValueProblems } {
  const problems: ValueProblems = {};
  const value = readAmount(text);
  if (value === null) problems.value = "Enter what it’s worth.";
  if (!valuedOn || valuedOn > today) problems.valuedOn = NOT_IN_FUTURE;
  if (value === null || problems.valuedOn) return { problems };
  return { now: { date: valuedOn, value, method } };
}

export function readAsset(
  fields: AssetFields,
  // The asset as it was when the form opened. Null for a new one, which also needs a value.
  opened: Asset | null,
  today: string,
): { values: AssetValues; now: NewValue | null } | { problems: AssetProblems } {
  const { type, ownerId, purchasedOn, loanId } = fields;
  const problems: AssetProblems = {};
  const name = fields.name.trim();
  if (!name) problems.name = "Give this asset a name.";
  if (purchasedOn > today && purchasedOn !== opened?.purchasedOn) {
    problems.purchasedOn = "The date can’t be in the future.";
  } else if (opened?.soldOn && purchasedOn > opened.soldOn) {
    problems.purchasedOn = `It was sold on ${fmtDate(opened.soldOn)}, so it was bought by then.`;
  }
  const purchasePrice = fields.purchasePrice.trim() ? readAmount(fields.purchasePrice) : null;
  if (fields.purchasePrice.trim() && purchasePrice === null) {
    problems.purchasePrice = "Enter an amount, or leave it empty.";
  }
  const valued = opened ? { now: null } : readValue(fields, today);
  if ("problems" in valued) return { problems: { ...problems, ...valued.problems } };
  if (Object.keys(problems).length) return { problems };
  return {
    values: {
      name,
      type,
      ownerId: ownerId || null,
      purchasedOn: purchasedOn || null,
      purchasePrice,
      loanId: loanId || null,
      notes: fields.notes.trim(),
    },
    now: valued.now,
  };
}

export interface SaleFields {
  price: string;
  soldOn: string;
}

export function readSale(
  { price, soldOn }: SaleFields,
  { purchasedOn }: Pick<Asset, "purchasedOn">,
  today: string,
): { sale: Pick<Asset, "soldOn" | "soldPrice"> } | { problems: Partial<SaleFields> } {
  const problems: Partial<SaleFields> = {};
  const soldPrice = readAmount(price);
  if (soldPrice === null) problems.price = "Enter what you sold it for.";
  if (!soldOn || soldOn > today) problems.soldOn = "Choose today or an earlier day.";
  else if (purchasedOn && soldOn < purchasedOn) problems.soldOn = "That’s before you bought it.";
  return Object.keys(problems).length ? { problems } : { sale: { soldOn, soldPrice } };
}
