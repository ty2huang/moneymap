import { expect, test } from "vitest";
import { E8 } from "../lib/shares";
import {
  blankTrade,
  fieldsOf,
  guessStock,
  readTrade,
  suggestedStocks,
  tidyStock,
  totalOf,
  withStock,
  withSymbol,
} from "./form";
import {
  cashChange,
  makeRowBuilder,
  REPORT_FILTERS,
  readStock,
  type TradePatch,
  unclearSymbols,
} from "./rows";
import { planEdit } from "./rules";
import { SecurityList } from "./SecurityList";
import { clientThatFinds, LISTINGS, records, trade } from "./testClient";

function edit(patch: TradePatch) {
  const plan = planEdit(trade.id, trade, patch, records);
  if ("error" in plan) return plan.error;
  return plan.edit?.op === "update" ? plan.edit.patch : plan.edit;
}

test("symbols are kept in capitals", () => {
  expect(edit({ symbol: " acme " })).toEqual({ symbol: "ACME" });
  expect(edit({ symbol: "madeup" })).toBeNull();
});

test("only goes in an investment account that’s in use", () => {
  expect(edit({ accountId: "chequing" })).toBe("chequing isn’t an investment account.");
  expect(edit({ accountId: "old" })).toBe("old is disabled.");
  expect(edit({ accountId: "gone" })).toBe("Choose an account.");
});

test("the fee adds to what a purchase costs, and comes off a sale", () => {
  expect(cashChange(trade)).toBe(-5100);
  expect(cashChange({ ...trade, side: "sell" })).toBe(4900);
  expect(cashChange({ ...trade, price: null })).toBeNull();
  // Shares from a split.
  expect(cashChange({ ...trade, price: 0, fee: 0 })).toBe(-0);
});

test.each([
  ["tsx:xeqt", { symbol: "XEQT", exchange: "TSX" }],
  ["XEQT.TO", { symbol: "XEQT", exchange: "TSX" }],
  ["RCI-B.TO", { symbol: "RCI.B", exchange: "TSX" }],
  ["png.v", { symbol: "PNG", exchange: "TSXV" }],
  [" brk.b ", { symbol: "BRK.B" }],
  ["TSX-V: abc", { symbol: "ABC", exchange: "TSX-V" }],
  ["CBOE.CA:ABC", { symbol: "ABC", exchange: "CBOE.CA" }],
  ["NYSE:BRK-B", { symbol: "BRK.B", exchange: "NYSE" }],
  ["bce-pa", { symbol: "BCE.PR.A" }],
  ["ENB-PFA.TO", { symbol: "ENB.PF.A", exchange: "TSX" }],
  ["BTC-USD", { symbol: "BTC-USD" }],
])("reads the stock in %j", (text, stock) => {
  expect(readStock(text)).toEqual(stock);
});

test("a symbol goes on the exchange that fits the account’s currency, if that’s clear", async () => {
  const list = new SecurityList(clientThatFinds(LISTINGS));
  expect(list.exchangeFor("T", "CAD", [])).toBe("");
  for (const symbol of ["T", "AAPL", "MSFT", "ETHC"]) expect(await list.lookUp(symbol)).toBe(true);
  expect(await list.lookUp("OTHER")).toBe(false);
  expect(list.exchangeFor("T", "CAD", [])).toBe("");
  expect(list.exchangeFor("T", "USD", [])).toBe("NYSE");
  expect(list.exchangeFor("AAPL", "USD", [])).toBe("NASDAQ");
  expect(list.exchangeFor("AAPL", "CAD", [])).toBe("");
  expect(list.exchangeFor("MSFT", "CAD", [])).toBe("");
  expect(list.exchangeFor("ETHC", "CAD", [])).toBe("CBOE CANADA");
});

test("a symbol goes on the exchange that it was last traded on in the same currency", () => {
  const list = new SecurityList(clientThatFinds({}));
  const traded = [
    { symbol: "AAPL", exchange: "NASDAQ", currency: "CAD", date: "2026-05-01" },
    { symbol: "AAPL", exchange: "TSX", currency: "CAD", date: "2026-04-01" },
    { symbol: "T", exchange: "NYSE", currency: "USD", date: "2026-05-01" },
  ] as const;
  expect(list.exchangeFor("AAPL", "CAD", traded)).toBe("NASDAQ");
  expect(list.exchangeFor("T", "CAD", traded)).toBe("");
});

test("reads a whole name that a search found", async () => {
  const list = new SecurityList(clientThatFinds(LISTINGS));
  await list.search("T");
  await list.search("shopify");
  expect(list.read("telus corporation", "CAD", [])).toEqual({ symbol: "T", exchange: "TSX" });
  expect(list.read("telus corp", "CAD", [])).toBeNull();
  // Its receipts in Canada have another name, and someone in a CAD account can mean those.
  await list.lookUp("AAPL");
  expect(list.read("Apple Inc.", "CAD", [])).toEqual({ symbol: "AAPL", exchange: "" });
  expect(list.read("Apple Inc.", "USD", [])).toEqual({ symbol: "AAPL", exchange: "NASDAQ" });
  expect(list.read("Apple CDR (CAD hedged)", "CAD", [])).toEqual({
    symbol: "AAPL",
    exchange: "TSX",
  });
  // This search didn't have to find every listing.
  await list.search("microsoft");
  expect(list.read("Microsoft Corporation", "CAD", [])).toEqual({ symbol: "MSFT", exchange: "" });
  expect(list.read("Shopify Inc.", "CAD", [])).toEqual({ symbol: "SHOP", exchange: "" });
});

test("older trades keep symbols that couldn’t be typed now", () => {
  const list = new SecurityList(clientThatFinds({}));
  expect(list.read("td mmf", "CAD", [])).toBeNull();
  expect(list.read("td mmf", "CAD", [{ symbol: "TD MMF", exchange: "" }])).toEqual({
    symbol: "TD MMF",
    exchange: "",
  });
});

test("looking up a symbol waits for what someone is typing, and starts over if that ends it", async () => {
  const asked: string[] = [];
  const failing: (() => void)[] = [];
  const client = clientThatFinds(LISTINGS);
  const answer = client.ask;
  client.ask = (message) => {
    asked.push(message.case === "searchSecurities" ? message.value.query : "");
    failing.splice(0).forEach((fail) => {
      fail();
    });
    if (asked.length > 1) return answer(message);
    return new Promise((_, reject) => failing.push(() => reject(new Error("replaced"))));
  };
  const list = new SecurityList(client);
  const looking = list.lookUp("MSFT");
  await expect.poll(() => asked.length).toBe(1);
  expect(await list.search("T")).toHaveLength(2);
  expect(await looking).toBe(true);
  expect(asked).toEqual(["MSFT", "T", "MSFT"]);
});

test("knows the names of the household’s own shares", async () => {
  const list = new SecurityList(clientThatFinds({ "": [["TSX", "T", "TELUS Corporation"]] }));
  const stop = list.names.subscribe(() => undefined);
  await expect.poll(() => list.nameOf({ symbol: "T", exchange: "TSX" })).toBe("TELUS Corporation");
  stop();
});

test("only shows the exchange of symbols that are on several, or on none", () => {
  const on = (symbol: string, exchange: string) => ({ symbol, exchange });
  const trades = [
    on("T", "TSX"),
    on("T", "NYSE"),
    on("XEQT", "TSX"),
    on("XEQT", "TSX"),
    on("SHOP", ""),
  ];
  expect([...unclearSymbols(trades)]).toEqual(["T", "SHOP"]);
});

test("the trade form only totals and saves unambiguous amounts", () => {
  const row = blankTrade(records.account, "2026-12-01", "tfsa");
  const securities = new SecurityList(clientThatFinds({}));
  const context = { row, rows: [], securities, currency: row.currency };
  const fields = { ...fieldsOf(row), symbol: "T", shares: "1.125", price: "20" };
  for (const field of ["shares", "price", "fee"]) {
    const typed = { ...fields, [field]: "1,125" };
    expect(totalOf(typed)).toBeNull();
    expect(readTrade(typed, context)).toMatchObject({
      problem: { field, message: expect.stringContaining("period") },
    });
  }
  expect(totalOf(fields)).toBe(-2250);
  expect(readTrade(fields, context)).toMatchObject({
    patch: { shares: 112_500_000, price: 20 * E8, fee: 0 },
  });
});

test("editing an existing trade keeps whole shares in the thousands and fractional prices", () => {
  const row = {
    ...blankTrade(records.account, trade.date, trade.accountId),
    ...trade,
    isNew: false,
    shares: 1125 * E8,
    price: 112_500_001,
  };
  const securities = new SecurityList(clientThatFinds({}));
  const context = { row, rows: [row], securities, currency: row.currency };
  expect(readTrade(fieldsOf(row), context)).toMatchObject({
    patch: { shares: row.shares, price: row.price, fee: row.fee },
  });
});

test("the form reads a stock with its exchange in either field", async () => {
  const securities = new SecurityList(clientThatFinds(LISTINGS));
  await securities.lookUp("T");
  const rows = makeRowBuilder()(records.trade, records.account, new Map());
  const row = blankTrade(records.account, "2026-12-01", "tfsa");
  const context = { row, rows, securities, currency: row.currency };
  const fields = { ...fieldsOf(row), shares: "10", price: "5", fee: "1" };
  const typed = { ...fields, ...withSymbol(fields, "nyse:t") };
  expect(tidyStock(typed, context)).toMatchObject({ symbol: "T", exchange: "NYSE" });
  expect(readTrade(typed, context)).toMatchObject({
    patch: { symbol: "T", exchange: "NYSE", shares: 10 * E8, price: 5 * E8, fee: 100 },
  });
  expect(totalOf(typed)).toBe(-5100);
  const unclear = { ...fields, ...withSymbol(fields, "T") };
  expect(guessStock(unclear, context)).toMatchObject({ exchange: "", exchanges: ["NYSE", "TSX"] });
  const found = await securities.search("T");
  const suggested = suggestedStocks("T", found, context);
  expect([...suggested.keys()]).toEqual(["TSX:MADEUP", "TSX:T", "NYSE:T"]);
  const telus = suggested.get("TSX:T");
  if (!telus) throw new Error("There's no TSX:T");
  const chosen = { ...fields, ...withStock(fields, telus) };
  expect(guessStock(chosen, context)).toMatchObject({ name: "TELUS Corporation", exchanges: [] });
  // Its exchange goes with it.
  expect(withSymbol(chosen, "TD")).toEqual({ symbol: "TD", exchange: "" });
});

test("a report’s amounts open only the trades that count in them", () => {
  const { feePayer, tradedIn } = REPORT_FILTERS;
  const [row] = makeRowBuilder()(records.trade, records.account, new Map());
  if (!row) throw new Error("There's no row");
  const foundBy = (patch: TradePatch) =>
    [feePayer, tradedIn].map(({ accountsOf }) => accountsOf({ ...row, ...patch }));
  expect(foundBy({})).toEqual([["tfsa"], ["tfsa"]]);
  expect(foundBy({ fee: 0 })).toEqual([[], ["tfsa"]]);
  for (const patch of [{ symbol: "" }, { shares: null }, { price: null }]) {
    expect(foundBy(patch)).toEqual([[], []]);
  }
  expect(foundBy({ price: 0, fee: 0 })).toEqual([[], []]);
});
