import { expect, test } from "vitest";
import { noRecords, type Records, type Trade } from "../data/model";
import { account, byId } from "../data/testRecords";
import { E8 } from "../lib/shares";
import { pastedBlock, readBlock } from "../sheet/blocks";
import { reportFilters, tradeColumns } from "./columns";
import { cashChange, makeRowBuilder, readStock, type TradePatch } from "./rows";
import { planEdit } from "./rules";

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
  const [row] = makeRowBuilder()(records.trade, records.account);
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
  [" brk.b ", { symbol: "BRK.B" }],
  ["TSX-V: abc", { symbol: "ABC", exchange: "TSX-V" }],
  ["CBOE.CA:ABC", { symbol: "ABC", exchange: "CBOE.CA" }],
])("reads the stock in %j", (text, stock) => {
  expect(readStock(text)).toEqual(stock);
});

test("pasting an empty amount keeps the price that came with it", () => {
  const rows = makeRowBuilder()(records.trade, records.account);
  const [row] = rows;
  if (!row) throw new Error("There's no row");
  const accounts = [...records.account.values()];
  const columns = tradeColumns({
    accounts,
    accountName: (id) => id,
    getRows: () => rows,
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
