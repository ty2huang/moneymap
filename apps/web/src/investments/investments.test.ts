import type { HouseholdClient } from "@moneymap/client/data/client";
import type { Edit } from "@moneymap/client/data/model";
import { account, byId } from "@moneymap/client/data/testRecords";
import { makeRowBuilder } from "@moneymap/client/investments/rows";
import { SecurityList } from "@moneymap/client/investments/SecurityList";
import { clientThatFinds, LISTINGS, records, trade } from "@moneymap/client/investments/testClient";
import { E8 } from "@moneymap/client/lib/shares";
import { expect, test } from "vitest";
import { blockText, pastedBlock, readBlock } from "../sheet/blocks";
import { tradeColumns } from "./columns";
import { tradeSource } from "./source";

function pasteAtShares(text: string) {
  const rows = makeRowBuilder()(records.trade, records.account, new Map());
  const [row] = rows;
  if (!row) throw new Error("There's no row");
  const accounts = [...records.account.values()];
  const securities = new SecurityList(clientThatFinds({}));
  const columns = tradeColumns(
    {
      accounts,
      accountName: (id) => id,
      getRows: () => rows,
      securities,
      home: "CAD",
      canEdit: true,
    },
    accounts,
  );
  const cell = { r: 0, id: row.id, c: columns.findIndex((x) => x.key === "shares") };
  const block = pastedBlock(text, { cur: cell, end: cell, isWhole: false }, rows);
  return readBlock(block, columns, row);
}

test("pasting shares and prices with commas requires a decimal point", () => {
  const error = expect.stringContaining("period");
  expect(pasteAtShares("1,125\t1,1250")).toEqual({
    changes: [],
    problems: [error, error],
    skippedRows: [],
  });
  expect(pasteAtShares("1,125.00\t1.125").changes[0]?.patch).toEqual({
    shares: 1125 * E8,
    price: 112_500_000,
  });
});

test("pasting an empty amount keeps the price that came with it", () => {
  expect(pasteAtShares("20\t7.50\t\t").changes[0]?.patch).toEqual({
    shares: 20 * E8,
    price: 7.5 * E8,
    fee: 0,
  });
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
  const { source, saved } = sourceWith(client);
  const [row] = source.read().rows;
  if (!row) throw new Error("There's no row");
  source.edit([{ row, patch: { symbol: "NEW", exchange: "" } }]);
  await new Promise((resolve) => setTimeout(resolve));
  client.store.setState({ status: "connecting" });
  expect(source.read().canEdit).toBe(false);
  expect(saved).toHaveLength(1);
  client.ask = answer;
  client.store.setState({ status: "live" });
  expect(source.read().canEdit).toBe(true);
  await expect.poll(() => saved.length).toBe(2);
  expect(saved[1]).toEqual({
    op: "update",
    kind: "trade",
    id: trade.id,
    patch: { symbol: "NEW", accountId: trade.accountId, exchange: "TSXV" },
    expected: { symbol: "NEW", accountId: trade.accountId, exchange: "" },
  });
});

test("a trade needs a name unique across the whole household", () => {
  const client = clientThatFinds(LISTINGS);
  const accounts = [
    account("tfsa", { type: "tfsa", name: "Travel" }),
    account("bank", { name: "TRAVEL" }),
    account("chequing"),
  ];
  client.store.setState({ records: { ...records, account: byId(accounts) } });
  const { columns, makeBlank } = sourceWith(client).source.read();
  const blank = makeBlank("2026-12-23", "tfsa");
  const at = { r: 0, id: blank.id, c: columns.findIndex((x) => x.key === "account") };
  const block = pastedBlock("Travel\tBuy\nchequing\tSell", { cur: at, end: at, isWhole: false }, [
    blank,
  ]);
  const result = readBlock(block, columns, blank);
  expect(result.changes).toEqual([]);
  expect(result.skippedRows).toHaveLength(2);
});

test("a pending exchange lookup cannot edit a restored trade", async () => {
  const client = clientThatFinds({ NEW: [["TSXV", "NEW", "New Mines Ltd."]] });
  const answer = client.ask;
  client.ask = () => Promise.reject(new Error("offline"));
  const { source, saved } = sourceWith(client);
  const [row] = source.read().rows;
  if (!row) throw new Error("There's no row");
  source.edit([{ row, patch: { symbol: "NEW", exchange: "" } }]);
  await new Promise((resolve) => setTimeout(resolve));
  client.store.setState({ status: "connecting" });
  Object.assign(client, { epoch: "restored" });
  client.ask = answer;
  client.store.setState({ status: "live" });
  await new Promise((resolve) => setTimeout(resolve));
  expect(saved).toHaveLength(1);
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
