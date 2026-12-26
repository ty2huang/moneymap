import { describe, expect, test } from "vitest";
import { noRecords, type Records, type Transfer } from "../data/model";
import { account, byId } from "../data/testRecords";
import { blankTransfer, fieldsOf, readTransfer, receivingOf, withDate } from "./form";
import { costOf, makeRowBuilder, receivedOf, type TransferPatch } from "./rows";
import { planEdit } from "./rules";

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
function edit(patch: TransferPatch, saved = transfer()) {
  const plan = planEdit(saved.id, saved, patch, recordsWith(saved));
  if ("error" in plan) return plan.error;
  return plan.edit?.op === "update" ? plan.edit.patch : plan.edit;
}

describe("editing a transfer", () => {
  test("moving the day moves its arrival too", () => {
    expect(edit({ date: "2026-12-30" })).toEqual({ date: "2026-12-30", receivedOn: "2027-01-01" });
    expect(edit({ receivedOn: "2026-11-30" })).toBe("It can’t arrive before it was sent.");
  });

  test("needs two different accounts, or one", () => {
    expect(edit({ toId: "chequing" })).toBe("Choose two different accounts.");
    expect(edit({ toId: null })).toEqual({ toId: null });
    expect(edit({ fromId: null }, transfer({ toId: null }))).toBe("Choose at least one account.");
  });

  test("can't be put in a disabled account, but can stay in one", () => {
    expect(edit({ toId: "old" })).toBe("old is disabled.");
    expect(edit({ sent: 5 }, transfer({ toId: "old" }))).toEqual({ sent: 5 });
  });

  test("less can arrive than was sent, but not more", () => {
    expect(edit({ received: 9800 })).toEqual({ received: 9800 });
    expect(edit({ received: 10001 })).toMatch(/^More can’t arrive/);
    // The same amount is what an empty one means.
    expect(edit({ received: 10000 })).toBeNull();
  });

  test("changing to another currency clears what arrived", () => {
    expect(edit({ toId: "dollars" }, transfer({ received: 9800 }))).toEqual({
      toId: "dollars",
      received: null,
    });
    expect(edit({ received: 20000 }, transfer({ toId: "dollars" }))).toEqual({ received: 20000 });
  });
});

const rowOf = (saved: Transfer) => {
  const [row] = makeRowBuilder()(byId([saved]), recordsWith(saved).account);
  if (!row) throw new Error("There's no row");
  return row;
};

test("what didn’t arrive is a fee, or interest on a loan", () => {
  expect(costOf(rowOf(transfer({ received: 9800 })))).toEqual({ what: "fee", cents: 200 });
  expect(costOf(rowOf(transfer({ toId: "mortgage", received: 4000 })))).toEqual({
    what: "interest",
    cents: 6000,
  });
  for (const elsewhere of [{ toId: null }, { fromId: null }]) {
    expect(costOf(rowOf(transfer({ ...elsewhere, received: 9800 })))).toEqual({
      what: "fee",
      cents: 200,
    });
  }
  const exchange = rowOf(transfer({ toId: "dollars", received: null }));
  expect(costOf(exchange)).toBeNull();
  expect(receivedOf(exchange)).toBeNull();
  expect(receivedOf(rowOf(transfer()))).toBe(10000);
});

test("the form says what the part that didn’t arrive is", () => {
  const { account } = recordsWith(transfer());
  const row = blankTransfer(account, "2026-12-01", "chequing", "mortgage");
  const typed = { ...fieldsOf(row), sent: "1,000", received: "400" };
  const saying = (patch: Partial<typeof typed>) => {
    const { label, hint } = receivingOf({ ...typed, ...patch }, row, [...account.values()], "CAD");
    return [label, hint];
  };
  expect(saying({})).toEqual(["Principal paid", "The other $600.00 is interest."]);
  expect(saying({ toId: "savings" })).toEqual(["Amount received", "The other $600.00 is a fee."]);
  expect(saying({ toId: "dollars" })[1]).toMatch(/exchange rate/);
});

test("reads what’s typed in the form", () => {
  const typed = { ...fieldsOf(rowOf(transfer())), received: " " };
  expect(readTransfer(typed)).toMatchObject({ patch: { sent: 10000, received: null } });
  const wrongIn = (patch: Partial<typeof typed>) => {
    const read = readTransfer({ ...typed, ...patch });
    return "problem" in read ? read.problem.field : null;
  };
  expect(wrongIn({ sent: "" })).toBe("sent");
  expect(wrongIn({ received: "lots" })).toBe("received");
  expect(wrongIn({ receivedOn: "2026-11-30" })).toBe("receivedOn");
  // It arrives later, which moving the day it was sent doesn’t change until it’s saved.
  expect(withDate(typed, "2026-12-02")).toEqual({ date: "2026-12-02" });
  expect(withDate({ ...typed, receivedOn: typed.date }, "2026-12-02")).toEqual({
    date: "2026-12-02",
    receivedOn: "2026-12-02",
  });
});
