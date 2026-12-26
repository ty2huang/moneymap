import { noRecords, type Records, type Transfer } from "@moneymap/client/data/model";
import { account, byId } from "@moneymap/client/data/testRecords";
import { makeRowBuilder, type TransferPatch } from "@moneymap/client/transfers/rows";
import { expect, test } from "vitest";
import { feePayerFilter, transferColumns } from "./columns";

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

test("a fee is paid from where it was sent, or where it arrived if that’s outside", () => {
  const payersOf = (patch: TransferPatch) =>
    feePayerFilter([]).filter?.keysOf?.(rowOf(transfer(patch)));
  expect(payersOf({ received: 9800 })).toEqual(["chequing"]);
  expect(payersOf({ fromId: null, received: 9800 })).toEqual(["savings"]);
  expect(payersOf({ received: null })).toEqual([]);
  expect(payersOf({ received: 10000 })).toEqual([]);
  expect(payersOf({ toId: "mortgage", received: 4000 })).toEqual([]);
});

test("filling down leaves out an amount received that’s only worked out", () => {
  const accounts = [...recordsWith(transfer()).account.values()];
  const received = transferColumns({ accounts, home: "CAD", canEdit: true }).find(
    (x) => x.key === "received",
  );
  expect(received?.editText?.(rowOf(transfer()))).toBe("");
  expect(received?.editText?.(rowOf(transfer({ received: 9800 })))).toBe("98.00");
});
