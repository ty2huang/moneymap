import { expect, test } from "vitest";
import { byStock, knownSums, type Position } from "./positions";

const position = (patch: Partial<Position> = {}): Position => ({
  accountId: "tfsa",
  symbol: "XEQT",
  exchange: "TSX",
  name: "",
  currency: "CAD",
  shares: 10,
  averagePrice: 30,
  price: 40,
  priceFrom: null,
  value: 400,
  gain: 100,
  valueHome: 400,
  gainHome: 100,
  isMissingTrades: false,
  ...patch,
});

test("adds up a stock that’s in several accounts, with its average price", () => {
  const [stock, ...others] = byStock([
    position(),
    position({ accountId: "rrsp", shares: 30, averagePrice: 20, valueHome: 1200, gainHome: 600 }),
  ]);
  expect(others).toEqual([]);
  expect(stock).toMatchObject({ shares: 40, averagePrice: 23, value: 1600, gain: 700, cost: 900 });
  expect(stock?.parts.map(({ accountId }) => accountId)).toEqual(["rrsp", "tfsa"]);
});

test("keeps short positions and other currencies apart, with the largest first", () => {
  const stocks = byStock([
    position(),
    position({ currency: "USD", exchange: "NYSE", valueHome: 500 }),
    position({ shares: -30, valueHome: -1200, gainHome: 50 }),
  ]);
  expect(stocks.map(({ shares, value }) => [shares, value])).toEqual([
    [-30, -1200],
    [10, 500],
    [10, 400],
  ]);
  expect(stocks[0]?.cost).toBe(1250);
});

test("a stock without a price has no value, but doesn’t hide the others’", () => {
  const unknown = position({ symbol: "ACME", valueHome: null, gainHome: null });
  expect(byStock([unknown])[0]).toMatchObject({ value: null, gain: null, cost: null });
  expect(knownSums([unknown, position()])).toEqual({ value: 400, gain: 100, cost: 300 });
  expect(knownSums([unknown])).toEqual({ value: null, gain: null, cost: null });
});
