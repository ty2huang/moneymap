import { create } from "@bufbuild/protobuf";
import type { HouseholdClient } from "@moneymap/client/data/client";
import { type Edit, noRecords, type Records, type Trade } from "@moneymap/client/data/model";
import { account, byId } from "@moneymap/client/data/testRecords";
import { E8 } from "@moneymap/client/lib/shares";
import * as pb from "@moneymap/contract/home";
import { expect, test } from "vitest";
import { createStore } from "zustand/vanilla";
import { blockText, pastedBlock, readBlock } from "../sheet/blocks";
import { reportFilters, tradeColumns } from "./columns";
import { cashChange, makeRowBuilder, readStock, type TradePatch, unclearSymbols } from "./rows";
import { planEdit } from "./rules";
import { SecurityList } from "./SecurityList";
import { tradeSource } from "./source";

const trade: Trade = {
  id: "t",
  date: "2026-12-01",
  side: "buy",
  accountId: "tfsa",
  symbol: "MADEUP",
  exchange: "TSX",
  shares: 10 * E8,
  price: 5 * E8,
  fee: 100,
  description: "",
};
const records: Records = {
  ...noRecords(),
  account: byId([
    account("tfsa", { type: "tfsa" }),
    account("old", { type: "rrsp", disabledOn: "2026-06-01" }),
    account("chequing"),
  ]),
  trade: byId([trade]),
};

type Found = [exchange: string, symbol: string, name: string][];
// Fails for anything that isn't in found, like a server that Yahoo Finance doesn't answer.
function clientThatFinds(found: Record<string, Found>): HouseholdClient {
  const store = createStore(() => ({ status: "live", reportsVersion: 1, role: "owner", records }));
  const client = {
    store,
    onLive: (listener: () => void) =>
      store.subscribe((now, before) => {
        if (now.status === "live" && before.status !== "live") listener();
      }),
    async ask(message: pb.ClientMessage["message"]): Promise<pb.ServerMessage["message"]> {
      const list = message.case === "searchSecurities" && found[message.value.query];
      if (!list) return { case: "error", value: create(pb.ErrorSchema) };
      const securities = list.map(([exchange, symbol, name]) => ({ exchange, symbol, name }));
      return {
        case: "securities",
        value: create(pb.SearchSecuritiesResponseSchema, { securities }),
      };
    },
  };
  return client as unknown as HouseholdClient;
}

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

test("a report’s amounts open only the trades that count in them", () => {
  const [feePayer, tradedIn] = reportFilters((id) => id);
  const [row] = makeRowBuilder()(records.trade, records.account, new Map());
  if (!row) throw new Error("There's no row");
  const foundBy = (patch: TradePatch) =>
    [feePayer, tradedIn].map((x) => x?.filter?.keysOf?.({ ...row, ...patch }));
  expect(foundBy({})).toEqual([["tfsa"], ["tfsa"]]);
  expect(foundBy({ fee: 0 })).toEqual([[], ["tfsa"]]);
  for (const patch of [{ symbol: "" }, { shares: null }, { price: null }]) {
    expect(foundBy(patch)).toEqual([[], []]);
  }
  expect(foundBy({ price: 0, fee: 0 })).toEqual([[], []]);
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

test("pasting an empty amount keeps the price that came with it", () => {
  const rows = makeRowBuilder()(records.trade, records.account, new Map());
  const [row] = rows;
  if (!row) throw new Error("There's no row");
  const accounts = [...records.account.values()];
  const securities = new SecurityList(clientThatFinds({}));
  const columns = tradeColumns({
    accounts,
    accountName: (id) => id,
    getRows: () => rows,
    securities,
    home: "CAD",
    canEdit: true,
  });
  const cell = { r: 0, id: row.id, c: columns.findIndex((x) => x.key === "shares") };
  const block = pastedBlock("20\t7.50\t\t", { cur: cell, end: cell, isWhole: false }, rows);
  expect(readBlock(block, columns, row).changes[0]?.patch).toEqual({
    shares: 20 * E8,
    price: 7.5 * E8,
    fee: 0,
  });
});

const LISTINGS: Record<string, Found> = {
  T: [
    ["NYSE", "T", "AT&T Inc."],
    ["TSX", "T", "TELUS Corporation"],
  ],
  AAPL: [
    ["NASDAQ", "AAPL", "Apple Inc."],
    ["TSX", "AAPL", "APPLE CDR (CAD HEDGED)"],
  ],
  MSFT: [["NASDAQ", "MSFT", "Microsoft Corporation"]],
  ETHC: [["CBOE CANADA", "ETHC", "A fund on Cboe Canada"]],
  microsoft: [["NASDAQ", "MSFT", "Microsoft Corporation"]],
  shopify: [
    ["NASDAQ", "SHOP", "Shopify Inc."],
    ["TSX", "SHOP", "Shopify Inc."],
  ],
};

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

function sourceWith(client: HouseholdClient) {
  const saved: Edit[] = [];
  client.save = async (edits) => {
    saved.push(...edits);
    client.store.setState(({ records }) => {
      const trades = new Map(records.trade);
      for (const edit of edits) {
        const before = trades.get(edit.id);
        if (edit.op === "update" && before) trades.set(edit.id, { ...before, ...edit.patch });
        if (edit.op === "create" && edit.kind === "trade") trades.set(edit.id, edit.record);
      }
      return { records: { ...records, trade: trades } };
    });
    return { saved: true, refused: [] };
  };
  const me = { userId: "u", name: "Jordan Lee", role: "owner" } as const;
  return { source: tradeSource({ client, me, people: [me] }), saved };
}

test("a symbol that’s typed without its exchange gets it afterwards, once the server can be asked", async () => {
  const client = clientThatFinds({ NEW: [["TSXV", "NEW", "New Mines Ltd."]] });
  const answer = client.ask;
  client.ask = () => Promise.reject(new Error("offline"));
  client.store.setState({ status: "connecting" });
  const { source, saved } = sourceWith(client);
  const [row] = source.read().rows;
  if (!row) throw new Error("There's no row");
  source.edit([{ row, patch: { symbol: "NEW", exchange: "" } }]);
  await new Promise((resolve) => setTimeout(resolve));
  expect(saved).toHaveLength(1);
  client.ask = answer;
  client.store.setState({ status: "live" });
  await expect.poll(() => saved.length).toBe(2);
  expect(saved[1]).toEqual({
    op: "update",
    kind: "trade",
    id: trade.id,
    patch: { symbol: "NEW", accountId: trade.accountId, exchange: "TSXV" },
    expected: { symbol: "NEW", accountId: trade.accountId, exchange: "" },
  });
});

test("a copied trade stays the same stock in an account with another currency", async () => {
  const client = clientThatFinds(LISTINGS);
  const accounts = [
    account("tfsa", { type: "tfsa" }),
    account("us", { type: "rrsp", currency: "USD" }),
  ];
  const trades = [
    { ...trade, symbol: "T" },
    { ...trade, id: "u", accountId: "us", symbol: "T", exchange: "NYSE" },
  ];
  client.store.setState({
    records: { ...records, account: byId(accounts), trade: byId(trades) },
  });
  const { source, saved } = sourceWith(client);
  const { rows, columns, makeBlank } = source.read();
  const blank = { ...makeBlank("2026-12-23", "tfsa"), id: "new", isNew: true };
  const all = [...rows, blank];
  const paste = (text: string) => {
    const at = { r: 2, id: blank.id, c: 0 };
    const block = pastedBlock(text, { cur: at, end: at, isWhole: false }, all);
    source.edit(readBlock(block, columns, blank).changes);
    const last = saved.at(-1);
    return last?.op === "create" ? last.record : undefined;
  };
  const from = { r: 1, id: "u", c: 0 };
  const copied = blockText(
    { cur: from, end: { ...from, c: columns.length - 1 }, isWhole: true },
    all,
    columns,
  );
  expect(paste(copied)).toMatchObject({ symbol: "T", exchange: "NYSE", accountId: "us" });
  // From a spreadsheet that only has the symbol. The account comes after it.
  expect(paste(copied.replace("NYSE:", ""))).toMatchObject({ exchange: "NYSE", accountId: "us" });
});
