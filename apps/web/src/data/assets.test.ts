import { expect, test } from "vitest";
import { E8 } from "../lib/shares";
import { worthOf } from "./assets";
import { type Asset, type AssetValue, noRecords, type SharePrice } from "./model";
import { priceEdit, pricesOf } from "./prices";
import { byId } from "./testRecords";

const car: Asset = {
  id: "car",
  name: "Car",
  type: "vehicle",
  ownerId: null,
  purchasedOn: "2025-01-01",
  purchasePrice: 2000000,
  loanId: null,
  soldOn: null,
  soldPrice: null,
  notes: "",
};
const valued = (id: string, date: string, value: number): AssetValue => ({
  id,
  assetId: "car",
  date,
  value,
  method: "estimate",
});

test("an asset is worth its latest value, or else what it was bought for", () => {
  expect(worthOf(car, noRecords())).toEqual({
    value: 2000000,
    date: "2025-01-01",
    method: "purchasePrice",
  });
  expect(worthOf({ ...car, purchasePrice: null }, noRecords())).toBeNull();
  const assetValue = byId([valued("b", "2026-06-01", 1500000), valued("a", "2025-06-01", 1800000)]);
  expect(worthOf(car, { ...noRecords(), assetValue })?.value).toBe(1500000);
});

const price = (id: string, date: string, exchange = "TSX"): SharePrice => ({
  id,
  symbol: "MADEUP",
  exchange,
  currency: "CAD",
  date,
  price: 30 * E8,
});

test("a price replaces the one from the same day", () => {
  const share = { symbol: "MADEUP", exchange: "TSX", currency: "CAD" } as const;
  const sharePrice = byId([
    price("old", "2026-11-01"),
    price("new", "2026-12-01"),
    price("other", "2026-12-02", "NYSE"),
  ]);
  const records = { ...noRecords(), sharePrice };
  expect(pricesOf(share, records).map((p) => p.id)).toEqual(["new", "old"]);
  expect(priceEdit(share, "2026-12-01", 31 * E8, records)).toEqual({
    op: "update",
    kind: "sharePrice",
    id: "new",
    patch: { price: 31 * E8 },
  });
  expect(priceEdit(share, "2026-12-01", 30 * E8, records)).toBeNull();
  expect(priceEdit(share, "2026-12-02", 30 * E8, records)).toMatchObject({
    op: "create",
    record: { ...share, date: "2026-12-02", price: 30 * E8 },
  });
});
