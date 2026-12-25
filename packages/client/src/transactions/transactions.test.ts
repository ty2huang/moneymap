import { describe, expect, test } from "vitest";
import type { Records } from "../data/model";
import { fieldsOf, problemOf, readTransaction, type TransactionFields } from "./form";
import { linkOptions, planLinks } from "./links";
import { makeRowBuilder, type TransactionPatch, type TransactionRow } from "./rows";
import { planEdit, planFormEdit } from "./rules";
import { account, link, records, row, rows, transaction } from "./testTransactions";

describe("rows", () => {
  test("say what’s paid back and what’s owed", () => {
    expect(row("lunch")).toMatchObject({ linked: 4000, owed: 2000, currency: "CAD" });
    expect(row("pay")).toMatchObject({ linked: 4000, owed: 0 });
  });
  test("stay the same objects if nothing changed", () => {
    const build = makeRowBuilder();
    const { reimbursement, account } = records;
    const [before] = build(records.transaction, reimbursement, account);
    const next = new Map(records.transaction).set("taxi", transaction("taxi", { amount: 1 }));
    expect(build(next, reimbursement, account)[0]).toBe(before);
  });
});

describe("saving an edit", () => {
  const plan = (id: string, patch: TransactionPatch) => planEdit(id, row(id), patch, records);

  test("sends only what changed", () => {
    expect(plan("taxi", { payee: "Cab", amount: 3000 })).toMatchObject({
      edit: { op: "update", patch: { payee: "Cab" } },
    });
    expect(plan("taxi", { amount: 3000 })).toMatchObject({ edit: null });
  });
  test("follows the rules on reimbursements", () => {
    expect(plan("lunch", { amount: 3000 })).toEqual({
      error: "$40.00 of this has been paid back. Unlink that first.",
    });
    expect(plan("lunch", { amount: 5000 })).toEqual({
      error: "$60.00 of this is marked reimbursable. Lower that first.",
    });
    expect(plan("lunch", { accountId: "dollars" })).toHaveProperty("error");
    expect(plan("pay", { type: "expense" })).toHaveProperty("error");
    expect(plan("taxi", { reimbursable: 3001 })).toEqual({
      error: "That’s more than the $30.00 you spent.",
    });
  });
  test("an expense that becomes income is no longer reimbursable", () => {
    const owed = { ...row("taxi"), reimbursable: 1000 };
    expect(planEdit("taxi", owed, { type: "income" }, records)).toMatchObject({
      edit: { patch: { type: "income", reimbursable: 0 } },
    });
  });
  test("puts nothing new in an account that was disabled meanwhile", () => {
    const old = { ...account("old", "CAD"), disabledOn: "2026-12-22" };
    const now: Records = {
      ...records,
      account: new Map(records.account).set("old", old),
      transaction: new Map(records.transaction).set(
        "kept",
        transaction("kept", { accountId: "old" }),
      ),
    };
    const refused = { error: "old is disabled." };
    expect(planEdit(null, transaction("new", { accountId: "old" }), {}, now)).toEqual(refused);
    expect(planEdit("taxi", row("taxi"), { accountId: "old" }, now)).toEqual(refused);
    const kept = transaction("kept", { accountId: "old" });
    expect(planEdit("kept", kept, { payee: "Diner" }, now)).toHaveProperty("edit.op", "update");
  });
});

describe("saving a form that was open while someone else changed the transaction", () => {
  const opened = row("taxi");
  const meanwhile = (changes: TransactionPatch): Records => ({
    ...records,
    transaction: new Map(records.transaction).set("taxi", transaction("taxi", changes)),
  });
  const save = (values: TransactionPatch, now: Records) =>
    planFormEdit(opened, { ...opened, ...values }, now);

  test("keeps their other changes", () => {
    expect(save({ payee: "Cab" }, meanwhile({ amount: 3000, reimbursable: 1000 }))).toMatchObject({
      edit: { patch: { payee: "Cab" }, expected: { payee: opened.payee } },
    });
  });
  test("leaves out what they changed to the same", () => {
    expect(save({ payee: "Cab" }, meanwhile({ payee: "Cab" }))).toMatchObject({ edit: null });
  });
  test("is refused if they changed the same thing", () => {
    expect(save({ payee: "Cab" }, meanwhile({ payee: "Bus" }))).toMatchObject({
      edit: { patch: { payee: "Cab" }, expected: { payee: opened.payee } },
    });
  });
  test("goes by the rules for how it is now", () => {
    const now = meanwhile({ amount: 3000, reimbursable: 1000 });
    expect(save({ type: "income" }, now)).toMatchObject({
      edit: {
        patch: { type: "income", reimbursable: 0 },
        expected: { type: "expense", reimbursable: 1000 },
      },
    });
  });
  test("doesn’t complain about what the form doesn’t show", () => {
    expect(save({ amount: 500 }, meanwhile({ amount: 3000, reimbursable: 1000 }))).toEqual({
      error: "Someone else has changed this transaction. Close it and open it again.",
    });
    expect(save({ reimbursable: 9999 }, meanwhile({ amount: 3100 }))).toEqual({
      error: "That’s more than the $30.00 you spent.",
    });
    expect(save({ payee: "Cab" }, { ...records, transaction: new Map() })).toEqual({
      error: "Someone has deleted this transaction.",
    });
  });
});

describe("the form", () => {
  const read = (shown: TransactionRow, changes: Partial<TransactionFields>) =>
    readTransaction({ ...fieldsOf(shown), ...changes }, shown, [...records.account.values()]);
  const imported = { ...row("taxi"), amount: null };

  test("needs an amount, except for one that never had any", () => {
    expect(read(imported, { payee: "Cab" })).toMatchObject({
      patch: { payee: "Cab", amount: null },
    });
    expect(read({ ...imported, isNew: true }, {})).toHaveProperty("problem.field", "amount");
    expect(read(row("taxi"), { amount: "" })).toHaveProperty("problem.field", "amount");
    expect(read(imported, { amount: "-12.50" })).toMatchObject({ patch: { amount: 1250 } });
    expect(read(imported, { reimbursable: "5" })).toHaveProperty("problem.field", "amount");
  });
  test("shows what's wrong under the field that it's about", () => {
    const fieldOf = (id: string, patch: TransactionPatch) => {
      const planned = planEdit(id, row(id), patch, records);
      return (
        "error" in planned &&
        problemOf(planned.error, { ...fieldsOf(row(id)), ...patch } as TransactionFields).field
      );
    };
    expect(fieldOf("lunch", { accountId: "dollars" })).toBe("account");
    expect(fieldOf("lunch", { amount: 3000 })).toBe("reimbursable");
    expect(fieldOf("pay", { amount: 1 })).toBe("amount");
  });
});

describe("linking", () => {
  test("offers the other side, with what’s left of it", () => {
    const options = linkOptions(row("pay"), rows, records.reimbursement);
    expect(options.map(({ id, here, free, expected }) => ({ id, here, free, expected }))).toEqual([
      { id: "lunch", here: 4000, free: 10000, expected: 6000 },
      { id: "taxi", here: 0, free: 3000, expected: 0 },
    ]);
  });
  test("lowers first, then links", () => {
    const edits = planLinks(
      row("pay"),
      [
        { otherId: "taxi", before: undefined, amount: 2500 },
        { otherId: "lunch", before: link, amount: 1000 },
      ],
      records.reimbursement,
    );
    expect(edits).toMatchObject([
      { op: "update", id: "link", patch: { amount: 1000 } },
      { op: "create", record: { expenseId: "taxi", depositId: "pay", amount: 2500 } },
    ]);
  });
  test("unticking removes the link", () => {
    const changes = [{ otherId: "pay", before: link, amount: 0 }];
    expect(planLinks(row("lunch"), changes, records.reimbursement)).toEqual([
      { op: "delete", kind: "reimbursement", id: "link", expected: link },
    ]);
  });
  test("leaves alone the links someone else changed meanwhile", () => {
    const changes = [{ otherId: "taxi", before: undefined, amount: 2500 }];
    const edits = planLinks(row("pay"), changes, records.reimbursement);
    expect(edits.map((e) => e.op)).toEqual(["create"]);
  });
  test("says what it expects, so the server can refuse to overwrite someone else’s change", () => {
    const before = { ...link, amount: 3000 };
    const lower = [{ otherId: "lunch", before, amount: 1000 }];
    expect(planLinks(row("pay"), lower, records.reimbursement)).toMatchObject([
      { op: "update", id: "link", patch: { amount: 1000 }, expected: { amount: 3000 } },
    ]);
    const add = [{ otherId: "lunch", before: undefined, amount: 1000 }];
    expect(planLinks(row("pay"), add, records.reimbursement)).toMatchObject([
      { op: "update", id: "link", expected: { amount: 0 } },
    ]);
    expect(planLinks(row("pay"), lower, new Map())).toMatchObject([{ op: "update", id: "link" }]);
  });
});
