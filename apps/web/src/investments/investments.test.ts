import { create } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { expect, test } from "vitest";
import { createStore } from "zustand/vanilla";
import type { HouseholdClient } from "../data/client";
import { type Edit, noRecords, type Records, type Trade } from "../data/model";
import { account, byId } from "../data/testRecords";
import { E8 } from "../lib/shares";
import { pastedBlock, readBlock } from "../sheet/blocks";
import { tradeColumns } from "./columns";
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
  const client = {
    store: createStore(() => ({ status: "live", reportsVersion: 1, role: "owner", records })),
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

test.each([
  ["tsx:xeqt", { symbol: "XEQT", exchange: "TSX" }],
  ["XEQT.TO", { symbol: "XEQT", exchange: "TSX" }],
  ["RCI-B.TO", { symbol: "RCI.B", exchange: "TSX" }],
  ["png.v", { symbol: "PNG", exchange: "TSXV" }],
  [" brk.b ", { symbol: "BRK.B" }],
  ["TSX-V: abc", { symbol: "ABC", exchange: "TSX-V" }],
  ["CBOE.CA:ABC", { symbol: "ABC", exchange: "CBOE.CA" }],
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

test("a symbol goes on the exchange that fits the account’s currency", async () => {
  const list = new SecurityList(
    clientThatFinds({
      T: [
        ["NYSE", "T", "AT&T Inc."],
        ["TSX", "T", "TELUS Corporation"],
      ],
      AAPL: [["NASDAQ", "AAPL", "Apple Inc."]],
    }),
  );
  expect(list.read("t", "CAD", [])).toEqual({ symbol: "T", exchange: "" });
  expect(await list.lookUp("T")).toBe(true);
  expect(await list.lookUp("AAPL")).toBe(true);
  expect(await list.lookUp("OTHER")).toBe(false);
  expect(list.read("t", "CAD", [])).toEqual({ symbol: "T", exchange: "TSX" });
  expect(list.read("t", "USD", [])).toEqual({ symbol: "T", exchange: "NYSE" });
  expect(list.read("nyse:t", "CAD", [])).toEqual({ symbol: "T", exchange: "NYSE" });
  expect(list.read("AAPL", "CAD", [])).toEqual({ symbol: "AAPL", exchange: "NASDAQ" });
  expect(list.read("telus corporation", "CAD", [])).toEqual({ symbol: "T", exchange: "TSX" });
  expect(list.read("telus corp", "CAD", [])).toBeNull();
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

test("a symbol that’s typed without its exchange gets it afterwards", async () => {
  const client = clientThatFinds({ NEW: [["TSXV", "NEW", "New Mines Ltd."]] });
  const saved: Edit[] = [];
  client.save = async (edits) => {
    saved.push(...edits);
    client.store.setState(({ records }) => {
      const trades = new Map(records.trade);
      for (const edit of edits) {
        const before = trades.get(edit.id);
        if (edit.op === "update" && before) trades.set(edit.id, { ...before, ...edit.patch });
      }
      return { records: { ...records, trade: trades } };
    });
    return { saved: true, refused: [] };
  };
  const me = { userId: "u", name: "Jordan Lee", role: "owner" } as const;
  const source = tradeSource({ client, me, people: [me] });
  const [row] = source.read().rows;
  if (!row) throw new Error("There's no row");
  source.edit([{ row, patch: { symbol: "NEW", exchange: "" } }]);
  await expect.poll(() => saved.length).toBe(2);
  expect(saved[1]).toEqual({
    op: "update",
    kind: "trade",
    id: trade.id,
    patch: { exchange: "TSXV" },
  });
});
