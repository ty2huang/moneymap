import { expect, test } from "vitest";
import { CHOSEN_METHODS } from "../data/assets";
import type { Asset, Records } from "../data/model";
import { type AssetFields, blankValue, fieldsOf, neededOf, readAsset, readSale } from "./form";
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
const read = (fields: AssetFields, opened: Asset | null, known = records) =>
  readAsset(fields, opened, neededOf(opened, fields.startsWith, known), today);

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

test("a new asset starts with what it was bought for", () => {
  const fields = { ...fieldsOf(null, today), name: " Cottage " };
  expect(read(fields, null)).toEqual({
    problems: { purchasePrice: expect.any(String), purchasedOn: expect.any(String) },
  });
  const typed = { purchasePrice: "250,000.00", purchasedOn: "2019-05-01" };
  expect(read({ ...fields, ...typed, value: "9" }, null)).toMatchObject({
    values: { name: "Cottage", purchasePrice: 250_000_00, purchasedOn: "2019-05-01" },
    now: null,
  });
});

test("or with what it’s worth now", () => {
  const fields = { ...fieldsOf(null, today), name: "Cottage", startsWith: "value" as const };
  expect(read(fields, null)).toEqual({ problems: { value: expect.any(String) } });
  const typed = { value: "250000", purchasePrice: "oops", purchasedOn: "2027-01-01" };
  expect(read({ ...fields, ...typed }, null)).toMatchObject({
    values: { purchasePrice: null, purchasedOn: null },
    now: { date: today, value: 250_000_00, method: "estimate" },
  });
});

test("an asset that’s there can do without its purchase", () => {
  const home = asset("home", { purchasePrice: null, purchasedOn: null });
  expect(read(fieldsOf(home, today), home)).toMatchObject({
    values: { purchasePrice: null, purchasedOn: null },
    now: null,
  });
});

test("an asset keeps the purchase that’s all that says what it’s worth", () => {
  const home = asset("home");
  const cleared = { ...fieldsOf(home, today), purchasePrice: "", purchasedOn: "" };
  expect(read(cleared, home)).toEqual({
    problems: { purchasePrice: expect.any(String), purchasedOn: expect.any(String) },
  });
  const value = { id: "v", assetId: "home", date: today, value: 200, method: "estimate" as const };
  const known = { assetValue: new Map([["v", value]]) } as unknown as Records;
  expect(read(cleared, home, known)).toMatchObject({
    values: { purchasePrice: null, purchasedOn: null },
  });
});

test("an asset is bought before it’s sold", () => {
  const sold = asset("home", { soldOn: "2026-01-01" });
  const late = { ...fieldsOf(sold, today), purchasedOn: "2026-02-01" };
  expect(read(late, sold)).toEqual({ problems: { purchasedOn: expect.any(String) } });
  expect(readSale({ price: "5", soldOn: "2019-01-01" }, sold, today)).toEqual({
    problems: { soldOn: expect.any(String) },
  });
  expect(readSale({ price: "5", soldOn: today }, sold, today)).toEqual({
    sale: { soldOn: today, soldPrice: 500 },
  });
});

test("a new value isn’t what it was bought for", () => {
  expect(CHOSEN_METHODS).not.toContain("purchasePrice");
  expect(blankValue(today, "purchasePrice").method).toBe("estimate");
  expect(blankValue(today, "appraisal").method).toBe("appraisal");
});
