import { noRecords, type Records, type Transfer } from "@moneymap/client/data/model";
import { account, byId } from "@moneymap/client/data/testRecords";
import { makeRowBuilder, type TransferPatch } from "@moneymap/client/transfers/rows";
import { expect, test } from "vitest";
import { pastedBlock, readBlock } from "../sheet/blocks";
import { transferColumns } from "./columns";

const transfer = (patch: TransferPatch = {}): Transfer => ({
  id: "t",
  date: "2026-12-01",
  receivedOn: "2026-12-03",
  fromId: "chequing",
  toId: "savings",
  sent: 10000,
  received: null,
  description: "",
  ...patch,
});
const recordsWith = (saved: Transfer): Records => ({
  ...noRecords(),
  account: byId([
    account("chequing"),
    account("savings"),
    account("dollars", { currency: "USD" }),
    account("mortgage", { type: "mortgage" }),
    account("old", { disabledOn: "2026-06-01" }),
  ]),
  transfer: byId([saved]),
});
const rowOf = (saved: Transfer) => {
  const [row] = makeRowBuilder()(byId([saved]), recordsWith(saved).account);
  if (!row) throw new Error("There's no row");
  return row;
};

test("empty optional account cells don't create a transfer", () => {
  const accounts = [...recordsWith(transfer()).account.values()];
  const columns = transferColumns({ accounts, home: "CAD", canEdit: true });
  const blank = { ...rowOf(transfer({ toId: null, sent: null })), isNew: true };
  const cell = { r: 0, id: blank.id, c: columns.findIndex((x) => x.key === "to") };
  const block = pastedBlock("", { cur: cell, end: cell, isWhole: false }, [blank]);
  expect(readBlock(block, columns, blank).changes).toEqual([]);
});

test("an empty From in a new row means Elsewhere, not the default account", () => {
  const accounts = [...recordsWith(transfer()).account.values()];
  const columns = transferColumns({ accounts, home: "CAD", canEdit: true });
  const blank = { ...rowOf(transfer({ toId: null, sent: null })), isNew: true };
  const cell = { r: 0, id: blank.id, c: columns.findIndex((x) => x.key === "from") };
  const block = pastedBlock("\tsavings\t25", { cur: cell, end: cell, isWhole: false }, [blank]);
  expect(readBlock(block, columns, blank).changes).toEqual([
    { row: blank, patch: { fromId: null, toId: "savings", sent: 2500 } },
  ]);
});

test("a pasted line without account cells keeps the default or saved accounts", () => {
  const accounts = [...recordsWith(transfer()).account.values()];
  const columns = transferColumns({ accounts, home: "CAD", canEdit: true });
  const blank = { ...rowOf(transfer({ toId: null, sent: null })), isNew: true };
  const cell = { r: 0, id: blank.id, c: columns.findIndex((x) => x.key === "receivedOn") };
  const text = "2026-12-04\n2026-12-05\tsavings\tchequing\t25";
  const block = pastedBlock(text, { cur: cell, end: cell, isWhole: false }, [blank]);
  expect(readBlock(block, columns, blank).changes.map((x) => x.patch)).toEqual([
    { receivedOn: "2026-12-04" },
    { receivedOn: "2026-12-05", fromId: "savings", toId: "chequing", sent: 2500 },
  ]);
  const saved = rowOf(transfer());
  const over = pastedBlock(text, { cur: cell, end: cell, isWhole: false }, [saved]);
  const [first] = readBlock(over, columns, blank).changes;
  expect(first?.patch).not.toHaveProperty("fromId");
  expect(first?.patch).not.toHaveProperty("toId");
});

test("a bad account on either side skips the transfer, and Elsewhere must be unambiguous", () => {
  const saved = rowOf(transfer());
  const accounts = [...recordsWith(transfer()).account.values()];
  const paste = (text: string, row = saved) => {
    const columns = transferColumns({ accounts, home: "CAD", canEdit: true });
    const cell = { r: 0, id: row.id, c: columns.findIndex((x) => x.key === "from") };
    const block = pastedBlock(text, { cur: cell, end: cell, isWhole: false }, [row]);
    return readBlock(block, columns, row);
  };
  expect(paste("Typo\tsavings\t25").changes).toEqual([]);
  expect(paste("chequing\told\t25").changes).toEqual([]);
  const inOld = rowOf(transfer({ toId: "old" }));
  expect(paste("chequing\told\t25", inOld).changes).toHaveLength(1);
  expect(paste("chequing\tElsewhere\t25").changes[0]?.patch.toId).toBeNull();
  accounts.push(account("elsewhere"));
  expect(paste("chequing\tElsewhere\t25").changes).toEqual([]);
});

test("filling down leaves out an amount received that’s only worked out", () => {
  const accounts = [...recordsWith(transfer()).account.values()];
  const received = transferColumns({ accounts, home: "CAD", canEdit: true }).find(
    (x) => x.key === "received",
  );
  expect(received?.editText?.(rowOf(transfer()))).toBe("");
  expect(received?.editText?.(rowOf(transfer({ received: 9800 })))).toBe("98.00");
});
