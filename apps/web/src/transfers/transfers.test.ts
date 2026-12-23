import { describe, expect, test } from "vitest";
import { noRecords, type Records, type Transfer } from "../data/model";
import { account, byId } from "../data/testRecords";
import { pastedBlock, readBlock } from "../sheet/blocks";
import { transferColumns } from "./columns";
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

describe("pasting over a transfer", () => {
  const accounts = [...recordsWith(transfer()).account.values()];
  const columns = transferColumns({ accounts, home: "CAD", canEdit: true });
  function paste(cells: string[], first: string, saved: Transfer) {
    const row = rowOf(saved);
    const cell = { r: 0, id: saved.id, c: columns.findIndex((x) => x.key === first) };
    const block = pastedBlock(cells.join("\t"), { cur: cell, end: cell, isWhole: false }, [row]);
    const { changes, problems } = readBlock(block, columns, row);
    return { patch: changes[0]?.patch, problems };
  }

  test("an empty fee keeps the amount received that came with it", () => {
    expect(paste(["98.00", ""], "received", transfer())).toEqual({
      patch: { received: 9800 },
      problems: [],
    });
  });

  test("a fee works out the amount received, by the accounts that came with it", () => {
    const exchange = transfer({ fromId: "dollars", received: 13700 });
    const cells = ["chequing", "savings", "100.00", "", "2.00"];
    expect(paste(cells, "from", exchange)).toMatchObject({
      patch: { fromId: "chequing", received: 9800 },
      problems: [],
    });
    expect(paste(["dollars", "savings", "100.00", "", "2.00"], "from", transfer())).toMatchObject({
      patch: { fromId: "dollars", received: null },
      problems: [expect.stringMatching(/^Between two currencies/)],
    });
  });

  test("filling down leaves out an amount received that’s only worked out", () => {
    const received = columns.find((x) => x.key === "received");
    expect(received?.editText?.(rowOf(transfer()))).toBe("");
    expect(received?.editText?.(rowOf(transfer({ received: 9800 })))).toBe("98.00");
  });
});
