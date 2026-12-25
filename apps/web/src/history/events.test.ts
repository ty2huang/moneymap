import { makeBook } from "@moneymap/client/categories/book";
import {
  type Account,
  noRecords,
  type Records,
  type SavedRecord,
  type Transaction,
} from "@moneymap/client/data/model";
import type { HistoryEntry } from "@moneymap/client/data/reports";
import { account, byId } from "@moneymap/client/data/testRecords";
import { describe, expect, test } from "vitest";
import { eventsOf } from "./events";
import type { Context } from "./fields";

const coffee: Transaction = {
  id: "coffee",
  date: "2026-12-01",
  type: "expense",
  accountId: "Chequing",
  amount: 500,
  payee: "Coffee",
  categoryId: null,
  description: "",
  reimbursable: 0,
};
const saved = (patch: Partial<Transaction> = {}): SavedRecord => ({
  kind: "transaction",
  id: "coffee",
  record: { ...coffee, ...patch },
});

const entry = (
  minute: number,
  userId: string,
  before: SavedRecord | null,
  after: SavedRecord | null,
): HistoryEntry => ({ userId, at: new Date(Date.UTC(2026, 11, 1, 12, minute)), before, after });

function contextOf(patch: Partial<Records> = {}): Context {
  const records: Records = {
    ...noRecords(),
    account: byId([account("Chequing"), account("US", { currency: "USD" })]),
    transaction: byId([
      coffee,
      { ...coffee, id: "back", payee: "Sam" },
      { ...coffee, id: "another", payee: "Sam" },
    ]),
    ...patch,
  };
  return { records, book: makeBook(records.category, "default"), people: [], home: "CAD" };
}

// Takes them the way they happened.
const read = (entries: HistoryEntry[], { hasOlder = false, deleted = [] as Account[] } = {}) =>
  eventsOf(
    "coffee",
    { entries: entries.toReversed(), hasOlder, deletedAccounts: byId(deleted) },
    contextOf(),
  ).map(({ userId, what, lines }) => ({
    userId,
    what,
    lines: lines.map(({ id, ...line }) => line),
  }));

const link = (id: string, depositId: string, amount: number): SavedRecord => ({
  kind: "reimbursement",
  id,
  record: { id, expenseId: "coffee", depositId, amount },
});

describe("a record’s history", () => {
  test("shows what each person changed, the newest first", () => {
    const events = read([
      entry(0, "jordan", null, saved()),
      entry(1, "sam", saved(), saved({ amount: 750, accountId: "US" })),
      entry(2, "jordan", saved({ description: "x" }), saved({ description: "" })),
    ]);
    expect(events).toEqual([
      {
        userId: "jordan",
        what: "changed",
        lines: [{ label: "Description", from: "x", to: "" }],
      },
      {
        userId: "sam",
        what: "changed",
        lines: [
          { label: "Amount", from: "$5.00", to: "US$7.50" },
          { label: "Account", from: "Chequing", to: "US" },
        ],
      },
      { userId: "jordan", what: "added", lines: [] },
    ]);
  });

  test("joins one person’s changes when there’s no long pause between them", () => {
    const events = read([
      entry(0, "sam", saved(), saved({ amount: 600 })),
      entry(9, "sam", saved({ amount: 600 }), saved({ amount: 700 })),
      entry(18, "sam", saved({ amount: 700 }), saved({ amount: 700, payee: "Tea" })),
      entry(28, "sam", saved({ amount: 700 }), saved({ amount: 800 })),
    ]);
    expect(events.map(({ lines }) => lines)).toEqual([
      [{ label: "Amount", from: "$7.00", to: "$8.00" }],
      [
        { label: "Amount", from: "$5.00", to: "$7.00" },
        { label: "Paid to / from", from: "Coffee", to: "Tea" },
      ],
    ]);
  });

  test("leaves out what was put back at once", () => {
    const changed = saved({ amount: 600 });
    expect(read([entry(0, "sam", saved(), changed), entry(1, "sam", changed, saved())])).toEqual(
      [],
    );
  });

  test("counts filling in a new row as adding it, but not replacing what was there", () => {
    const events = read([
      entry(0, "sam", null, saved({ amount: null })),
      entry(1, "sam", saved({ amount: null }), saved({ amount: 500, payee: "Tea" })),
    ]);
    expect(events).toEqual([
      {
        userId: "sam",
        what: "added",
        lines: [{ label: "Paid to / from", from: "Coffee", to: "Tea" }],
      },
    ]);
  });

  test("tells restoring apart from adding, also without the oldest entries", () => {
    const events = [entry(0, "sam", saved(), null), entry(1, "jordan", null, saved())];
    expect(read(events).map(({ what }) => what)).toEqual(["restored", "deleted"]);
    expect(read(events.slice(1), { hasOlder: true }).map(({ what }) => what)).toEqual(["restored"]);
  });

  test("names what’s linked to a transaction, and what’s deleted", () => {
    const events = read([
      entry(0, "sam", null, link("one", "back", 200)),
      entry(20, "sam", link("one", "back", 200), link("one", "back", 300)),
      entry(40, "sam", link("two", "gone", 100), null),
      entry(60, "sam", saved(), saved({ accountId: "closed", categoryId: "removed" })),
    ]);
    expect(events.map(({ lines }) => lines)).toEqual([
      [
        { label: "Category", from: "", to: "a deleted category" },
        { label: "Account", from: "Chequing", to: "a deleted account" },
      ],
      [{ label: "Reimbursement from a deleted transaction", from: "$1.00" }],
      [{ label: "Reimbursement from Sam", from: "$2.00", to: "$3.00" }],
      [{ label: "Reimbursement from Sam", to: "$2.00" }],
    ]);
  });

  test("reads linking the same thing again as changing the link", () => {
    const events = read([
      entry(0, "sam", link("one", "back", 200), null),
      entry(1, "sam", null, link("two", "back", 300)),
      entry(20, "jordan", link("two", "back", 300), null),
      entry(21, "jordan", null, link("three", "back", 300)),
    ]);
    expect(events).toEqual([
      {
        userId: "sam",
        what: "changed",
        lines: [{ label: "Reimbursement from Sam", from: "$2.00", to: "$3.00" }],
      },
    ]);
  });

  test("shows a link that moved to another transaction from the same person", () => {
    const events = read([
      entry(0, "sam", link("one", "back", 200), null),
      entry(1, "sam", null, link("two", "another", 200)),
    ]);
    expect(events[0]?.lines).toEqual([
      { label: "Reimbursement from Sam", from: "$2.00" },
      { label: "Reimbursement from Sam", to: "$2.00" },
    ]);
  });

  test("shows a link that changed direction", () => {
    const reversed: SavedRecord = {
      kind: "reimbursement",
      id: "two",
      record: { id: "two", expenseId: "back", depositId: "coffee", amount: 200 },
    };
    const events = read([
      entry(0, "sam", link("one", "back", 200), null),
      entry(1, "sam", null, reversed),
    ]);
    expect(events[0]?.lines).toEqual([
      { label: "Reimbursement from Sam", from: "$2.00" },
      { label: "Reimbursement for Sam", to: "$2.00" },
    ]);
  });

  test("shows a reimbursement in the currency that the transaction had then", () => {
    const events = read([
      entry(0, "sam", null, link("one", "back", 200)),
      entry(20, "sam", link("one", "back", 200), null),
      entry(21, "sam", saved(), saved({ accountId: "US" })),
      entry(40, "sam", null, link("two", "back", 300)),
    ]);
    expect(events.map(({ lines }) => lines)).toEqual([
      [{ label: "Reimbursement from Sam", to: "US$3.00" }],
      [
        { label: "Account", from: "Chequing", to: "US" },
        { label: "Reimbursement from Sam", from: "$2.00" },
      ],
      [{ label: "Reimbursement from Sam", to: "$2.00" }],
    ]);
  });

  test("knows the name and currency of an account that was deleted later", () => {
    const events = read([entry(0, "sam", saved({ accountId: "Old", amount: 700 }), saved())], {
      deleted: [account("Old", { currency: "USD" })],
    });
    expect(events[0]?.lines).toEqual([
      { label: "Amount", from: "US$7.00", to: "$5.00" },
      { label: "Account", from: "Old", to: "Chequing" },
    ]);
  });

  test("tells lines about the same person apart", () => {
    const entries = [
      entry(0, "sam", null, link("one", "back", 200)),
      entry(1, "sam", null, link("two", "back", 300)),
    ];
    const [event] = eventsOf(
      "coffee",
      { entries, hasOlder: false, deletedAccounts: new Map() },
      contextOf(),
    );
    expect(event?.lines).toHaveLength(2);
    expect(new Set(event?.lines.map(({ id }) => id)).size).toBe(2);
  });
});
