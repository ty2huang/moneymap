import { expect, test } from "vitest";
import type { Records, SharePrice } from "../data/model";
import { shareKey } from "../data/prices";
import { priceHistory, readPrices, typedPrice } from "./prices";

const acme = { symbol: "ACME", exchange: "TSX", currency: "CAD" } as const;
const bond = { symbol: "BOND", exchange: "TSX", currency: "CAD" } as const;
const saved: SharePrice = { ...acme, id: "p1", date: "2026-06-10", price: 12_50000000 };
const records = {
  sharePrice: new Map([[saved.id, saved]]),
  account: new Map([["tfsa", { currency: "CAD" }]]),
  trade: new Map([
    ["t1", { ...acme, id: "t1", accountId: "tfsa", date: "2026-05-01", side: "buy", price: 1e9 }],
    ["t2", { ...bond, id: "t2", accountId: "tfsa", date: "2026-05-01", side: "buy", price: 2e9 }],
  ]),
} as unknown as Records;
const today = "2026-06-15";

test("shows the price that’s saved for the day until someone types another", () => {
  const key = shareKey(acme);
  expect(typedPrice(acme, { date: "2026-06-10", texts: {} }, records)).toBe("12.50");
  expect(typedPrice(acme, { date: "2026-06-11", texts: {} }, records)).toBe("");
  expect(typedPrice(acme, { date: "2026-06-10", texts: { [key]: "" } }, records)).toBe("");
});

test("of several shares, leaves out those without a new price", () => {
  const texts = { [shareKey(bond)]: "20.5" };
  expect(readPrices([acme, bond], { date: today, texts }, records, today)).toMatchObject({
    edits: [{ op: "create", record: { ...bond, date: today, price: 20_50000000 } }],
  });
  expect(readPrices([acme], { date: today, texts: {} }, records, today)).toEqual({
    problems: { prices: { [shareKey(acme)]: "Enter a price." } },
  });
});

test("replaces the day’s price, and refuses days that haven’t come", () => {
  const texts = { [shareKey(acme)]: "13" };
  expect(readPrices([acme], { date: "2026-06-10", texts }, records, today)).toEqual({
    edits: [{ op: "update", kind: "sharePrice", id: "p1", patch: { price: 13_00000000 } }],
  });
  expect(readPrices([acme], { date: "2026-06-16", texts }, records, today)).toMatchObject({
    problems: { date: expect.any(String), prices: {} },
  });
});

test("a price’s history has what was typed in, and what the share was traded for", () => {
  expect(
    priceHistory({ ...acme, priceFrom: null }, records).map(({ id, note }) => [id, note]),
  ).toEqual([
    ["p1", "Typed in"],
    ["t1", "Bought"],
  ]);
});
