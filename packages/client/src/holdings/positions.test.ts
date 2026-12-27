import { expect, test } from "vitest";
import { todayISO } from "../lib/dates";
import { byStock, isDownloaded, knownSums, type Position, sumsByCurrency } from "./positions";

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
  isUnclear: false,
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

test("has each stock and currency in its own amounts too, without an exchange rate as well", () => {
  const usd = { currency: "USD", symbol: "VTI" } as const;
  const list = [
    position({ ...usd, valueHome: 560, gainHome: 140 }),
    position({ ...usd, accountId: "rrsp", value: 100, gain: -20, valueHome: 140, gainHome: -28 }),
    position(),
  ];
  const [vti] = byStock(list);
  expect(vti).toMatchObject({ value: 700, own: { value: 500, gain: 80, cost: 420 } });
  expect(sumsByCurrency(list, "CAD")).toEqual([
    { currency: "CAD", value: 400, gain: 100, cost: 300 },
    { currency: "USD", value: 500, gain: 80, cost: 420 },
  ]);

  const unconverted = position({ ...usd, valueHome: null, gainHome: null });
  expect(byStock([unconverted])[0]).toMatchObject({ value: null, own: { value: 400, gain: 100 } });
});

test("a stock without a price has no value, but doesn’t hide the others’", () => {
  const unknown = position({
    symbol: "ACME",
    value: null,
    gain: null,
    valueHome: null,
    gainHome: null,
  });
  expect(byStock([unknown])[0]).toMatchObject({ value: null, gain: null, cost: null });
  expect(knownSums([unknown, position()])).toEqual({ value: 400, gain: 100, cost: 300 });
  expect(knownSums([unknown])).toEqual({ value: null, gain: null, cost: null });
});

test("a price has to be typed in once none has been downloaded for over a week", () => {
  const daysAgo = (days: number) => todayISO(new Date(Date.now() - days * 86_400_000));
  expect(isDownloaded({ priceFrom: { what: "market", date: daysAgo(7), quoted: 40 } })).toBe(true);
  expect(isDownloaded({ priceFrom: { what: "market", date: daysAgo(8), quoted: 40 } })).toBe(false);
  expect(isDownloaded({ priceFrom: null })).toBe(false);
});
