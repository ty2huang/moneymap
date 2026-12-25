import { changesTo } from "../data/changes";
import { type Plan, planOf } from "../data/edits";
import type { Records, Transaction } from "../data/model";
import { money } from "../lib/money";
import { uuidv7 } from "../lib/uuid";
import type { TransactionPatch, TransactionRow } from "./rows";

const spentOn = (t: Transaction) => (t.type === "expense" ? (t.amount ?? 0) : 0);

// The same rules as the server's, which has the last word. Checking here gives a reason right
// away, so change both together.
export function transactionError(
  t: Transaction,
  before: Transaction,
  patch: TransactionPatch,
  { account, reimbursement, transaction }: Records,
): string | null {
  const own = account.get(t.accountId);
  if (!own) return "Choose an account.";
  if (own.disabledOn && transaction.get(t.id)?.accountId !== own.id) {
    return `${own.name} is disabled.`;
  }
  const m = (cents: number) => money(cents, own.currency);
  const links = [...reimbursement.values()].filter(
    (l) => l.expenseId === t.id || l.depositId === t.id,
  );
  const linked = links.reduce((sum, l) => sum + l.amount, 0);
  const spent = spentOn(t);
  if (links[0]) {
    const was = account.get(before.accountId)?.currency;
    if (was && was !== own.currency) {
      return `Its reimbursements are in ${was}, so it needs a ${was} account.`;
    }
    if (links[0].depositId === t.id) {
      const received = t.type === "income" ? (t.amount ?? 0) : 0;
      if (linked > received) {
        return `${m(linked)} of this pays back other transactions. Unlink those first.`;
      }
    } else if (linked > spent) return `${m(linked)} of this has been paid back. Unlink that first.`;
    else if (linked > t.reimbursable) {
      return `${m(linked)} has already been paid back. Unlink that first to go lower.`;
    }
  }
  if (t.reimbursable <= spent) return null;
  if (patch.reimbursable === undefined) {
    return `${m(t.reimbursable)} of this is marked reimbursable. Lower that first.`;
  }
  return spent
    ? `That’s more than the ${m(spent)} you spent.`
    : "Only expenses can be reimbursable.";
}

export function planEdit(
  id: string | null,
  from: Omit<Transaction, "id">,
  patch: TransactionPatch,
  records: Records,
): Plan {
  const before: Transaction = {
    id: id ?? uuidv7(),
    date: from.date,
    type: from.type,
    accountId: from.accountId,
    amount: from.amount,
    payee: from.payee,
    categoryId: from.categoryId,
    description: from.description,
    reimbursable: from.reimbursable,
  };
  const next = { ...before, ...patch };
  if (next.amount !== null) next.amount = Math.abs(next.amount);
  const isLinked = [...records.reimbursement.values()].some(
    (l) => l.expenseId === next.id || l.depositId === next.id,
  );
  const mayBeUnspent = patch.amount !== undefined || patch.type !== undefined;
  if (mayBeUnspent && !spentOn(next) && !isLinked && !patch.reimbursable) next.reimbursable = 0;

  const error = transactionError(next, before, patch, records);
  if (error) return { error };
  return planOf("transaction", id === null, before, next);
}

// For a form that was open for a while. Someone else can have changed the transaction since, or the server, which raises
// what's reimbursable when a reimbursement is linked. Their changes stay, and the server refuses this one if it's to a
// field that they changed to something else.
export function planFormEdit(
  opened: TransactionRow,
  values: TransactionPatch,
  records: Records,
): Plan {
  if (opened.isNew) return planEdit(null, opened, values, records);
  const now = records.transaction.get(opened.id);
  if (!now) return { error: "Someone has deleted this transaction." };
  const changes = changesTo<Transaction>(opened, values);
  const planned = planEdit(opened.id, now, changes?.patch ?? {}, records);
  if ("error" in planned) {
    // It can be about something that the form doesn't show.
    const isOutdated = (["type", "accountId", "amount", "reimbursable"] as const).some(
      (field) => now[field] !== opened[field],
    );
    return isOutdated
      ? { error: "Someone else has changed this transaction. Close it and open it again." }
      : planned;
  }
  if (planned.edit?.op !== "update" || planned.edit.kind !== "transaction") {
    return planned;
  }
  const seen = { ...now, ...changes?.expected };
  const fields = Object.keys(planned.edit.patch) as (keyof Transaction)[];
  const expected = Object.fromEntries(fields.map((field) => [field, seen[field]]));
  return { ...planned, edit: { ...planned.edit, expected } };
}
