import { expect, test } from "vitest";
import type { Asset, Records } from "../data/model";
import { blankValue, fieldsOf, readAsset, readSale } from "./form";
import { assetOrder, assetTotals, equityShare } from "./worth";

const today = "2026-06-15";
const asset = (id: string, patch: Partial<Asset> = {}): Asset => ({
  id,
  name: id,
  type: "realEstate",
  ownerId: null,
  purchasedOn: "2020-01-01",
  purchasePrice: 100,
  loanId: null,
  notes: "",
  soldOn: null,
  soldPrice: null,
  ...patch,
});
const records = { assetValue: new Map() } as unknown as Records;

test("a loan on two assets counts once", () => {
  const owned = [asset("home", { loanId: "loan" }), asset("land", { loanId: "loan" })];
  const owing = (home: number | null) => new Map([["loan", { amount: 60, home, growth: 0 }]]);
  expect(assetTotals(owned, records, owing(60))).toEqual({ value: 200, owed: 60 });
  expect(assetTotals(owned, records, owing(null))).toEqual({ value: 200, owed: null });
  expect(assetTotals(owned, records, undefined)).toEqual({ value: 200, owed: undefined });
});

test("someone can owe more than an asset is worth", () => {
  expect(equityShare(100, 25)).toBe(0.75);
  expect(equityShare(100, 125)).toBe(0);
  expect(equityShare(0, 0)).toBe(0);
});

test("the ones that are sold come last", () => {
  const list = [
    asset("sold", { soldOn: today, purchasePrice: 900 }),
    asset("small"),
    asset("large", { purchasePrice: 500 }),
  ];
  expect(list.sort(assetOrder(records)).map(({ id }) => id)).toEqual(["large", "small", "sold"]);
});

test("a new asset needs a value, and one that’s there keeps its own", () => {
  const fields = { ...fieldsOf(null, today), name: " Cottage " };
  expect(readAsset(fields, null, today)).toEqual({ problems: { value: expect.any(String) } });
  expect(readAsset({ ...fields, value: "250,000" }, null, today)).toMatchObject({
    values: { name: "Cottage", purchasePrice: null, purchasedOn: null },
    now: { date: today, value: 250_000_00, method: "estimate" },
  });
  expect(readAsset(fieldsOf(asset("home"), today), asset("home"), today)).toMatchObject({
    now: null,
  });
});

test("an asset is bought before it’s sold", () => {
  const sold = asset("home", { soldOn: "2026-01-01" });
  const late = { ...fieldsOf(sold, today), purchasedOn: "2026-02-01" };
  expect(readAsset(late, sold, today)).toEqual({ problems: { purchasedOn: expect.any(String) } });
  expect(readSale({ price: "5", soldOn: "2019-01-01" }, sold, today)).toEqual({
    problems: { soldOn: expect.any(String) },
  });
  expect(readSale({ price: "5", soldOn: today }, sold, today)).toEqual({
    sale: { soldOn: today, soldPrice: 500 },
  });
});

test("a new value isn’t what it was bought for", () => {
  expect(blankValue(today, "purchasePrice").method).toBe("estimate");
  expect(blankValue(today, "appraisal").method).toBe("appraisal");
});
