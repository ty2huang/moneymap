import { expect, test } from "vitest";
import type { UnsavedCommit } from "./client";
import { type Edit, noRecords, type Records, type Transaction } from "./model";
import { describeCommit, reviewDetails } from "./review";
import { account, byId } from "./testRecords";

function held(edits: Edit[], records: Records): UnsavedCommit {
  return {
    commitId: "one",
    origin: "edit",
    edits,
    shown: edits,
    allOrNothing: false,
    ...reviewDetails(edits, records),
  };
}

test("offline review distinguishes prices by market and room by member", () => {
  const price = {
    id: "one",
    symbol: "ABC",
    exchange: "TSX",
    currency: "CAD",
    date: "2026-12-01",
    price: 100000000,
  } as const;
  const room = {
    id: "room1",
    userId: "u1",
    plan: "tfsa",
    asOf: price.date,
    amount: 500,
    lifetimeLeft: null,
  } as const;
  const records: Records = {
    ...noRecords(),
    sharePrice: byId([price, { ...price, id: "two", exchange: "NYSE", currency: "USD" }]),
    roomEntry: byId([room, { ...room, id: "room2", userId: "u2" }]),
  };
  const commit = held(
    [
      { op: "update", kind: "sharePrice", id: "one", patch: { price: 200000000 } },
      { op: "update", kind: "sharePrice", id: "two", patch: { price: 200000000 } },
      { op: "update", kind: "roomEntry", id: "room1", patch: { amount: 800 } },
      { op: "update", kind: "roomEntry", id: "room2", patch: { amount: 800 } },
    ],
    records,
  );
  const text = describeCommit(commit, null, [
    { userId: "u1", name: "Sam", role: "owner" },
    { userId: "u2", name: "Alex", role: "editor" },
  ]);
  expect(text).toContain("ABC · TSX · CAD");
  expect(text).toContain("ABC · NYSE · USD");
  expect(text).toContain("Sam (u1)");
  expect(text).toContain("Alex (u2)");
});

test("a deleted transfer keeps both original account names even if neither account was restored", () => {
  const transfer = {
    id: "move",
    date: "2026-11-01",
    receivedOn: "2026-11-01",
    fromId: "one",
    toId: "two",
    sent: 500,
    received: 500,
    description: "",
  };
  const commit = held([{ op: "delete", kind: "transfer", id: transfer.id }], {
    ...noRecords(),
    transfer: byId([transfer]),
    account: byId([account("one", { name: "Chequing" }), account("two", { name: "Savings" })]),
  });
  expect(describeCommit(commit, null)).toContain("Chequing · Savings");
  expect(describeCommit(commit, noRecords())).toContain("Chequing · Savings");
});

test("a deleted link never borrows the restored transaction's payee for its original values", () => {
  const expense: Transaction = {
    id: "expense",
    date: "2026-12-01",
    type: "expense",
    accountId: "cash",
    amount: 500,
    payee: "Coffee",
    categoryId: null,
    description: "",
    reimbursable: 500,
  };
  const link = { id: "link", expenseId: expense.id, depositId: "refund", amount: 500 };
  const records = { ...noRecords(), transaction: byId([expense]), reimbursement: byId([link]) };
  const commit = held([{ op: "delete", kind: "reimbursement", id: link.id }], records);
  const restored = { ...records, transaction: byId([{ ...expense, payee: "Tea" }]) };
  const text = describeCommit(commit, restored);
  expect(text).toContain("Coffee");
  expect(text).toMatch(/expense id .*Tea.*→ expense\n/);
  expect(describeCommit(commit, null)).not.toContain("Tea");
});
