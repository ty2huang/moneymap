import { uuidv7 } from "../lib/uuid";
import type { IconName } from "../look/icons";
import type { Asset, AssetType, AssetValue, Edit, Records, ValuationMethod } from "./model";

export const ASSET_TYPES: Record<AssetType, { label: string; icon: IconName }> = {
  realEstate: { label: "Real estate", icon: "home" },
  vehicle: { label: "Vehicle", icon: "car" },
  valuables: { label: "Jewelry & valuables", icon: "gem" },
  business: { label: "Business", icon: "briefcase" },
  other: { label: "Other", icon: "package" },
};

export const METHODS: Record<ValuationMethod, string> = {
  estimate: "Estimate",
  appraisal: "Appraisal",
  propertyAssessment: "Property assessment",
  marketComparison: "Market comparison",
  purchasePrice: "Purchase price",
};

// What an asset was bought for is saved with the asset itself, but values saved by older apps can say it's that.
export const CHOSEN_METHODS = (Object.keys(METHODS) as ValuationMethod[]).filter(
  (method) => method !== "purchasePrice",
);

// The latest first.
export const valuesOf = (
  assetId: string,
  { assetValue }: Pick<Records, "assetValue">,
): AssetValue[] =>
  [...assetValue.values()]
    .filter((v) => v.assetId === assetId)
    .sort((a, b) => (a.date < b.date ? 1 : -1));

// One value a day, so a second one replaces the first.
export function valueEdit(
  assetId: string,
  { date, value, method }: Pick<AssetValue, "date" | "value" | "method">,
  records: Records,
): Edit {
  const saved = valuesOf(assetId, records).find((v) => v.date === date);
  if (saved) return { op: "update", kind: "assetValue", id: saved.id, patch: { value, method } };
  const id = uuidv7();
  return { op: "create", kind: "assetValue", id, record: { id, assetId, date, value, method } };
}

export interface Worth {
  value: number;
  // Null if it's from the purchase, on a day that isn't known.
  date: string | null;
  method: ValuationMethod;
}

// The way the server works it out for net worth. Null if nothing is known.
export function worthOf(asset: Asset, records: Records): Worth | null {
  const [latest] = valuesOf(asset.id, records);
  if (latest) return { value: latest.value, date: latest.date, method: latest.method };
  if (asset.purchasePrice === null) return null;
  return { value: asset.purchasePrice, date: asset.purchasedOn, method: "purchasePrice" };
}
