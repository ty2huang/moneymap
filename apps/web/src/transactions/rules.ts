/*
 * What has to be true of a transaction. The server has the last word, and these are the same rules (see the contract's
 * Transaction), so people hear about a problem right away and in more words.
 */
import type { Edit, Records, Transaction } from "../data/model";
import { money } from "../lib/money";
import { uuidv7 } from "../lib/uuid";
import type { TransactionPatch } from "./rows";

const spentOn = (t: Transaction) => (t.type === "expense" ? (t.amount ?? 0) : 0);

/** Why a transaction can't be like this, if so. before: how it was. patch: what the person changed. */
export function transactionError(
  t: Transaction,
  before: Transaction,
  patch: TransactionPatch,
  { account, reimbursement }: Records,
): string | null {
  const own = account.get(t.accountId);
  if (!own) return "Choose an account.";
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

/** Something to save, or why it can't be. id: Null for a new transaction. */
export function planEdit(
  id: string | null,
  from: Omit<Transaction, "id">,
  patch: TransactionPatch,
  records: Records,
): { edit: Edit | null; id: string } | { error: string } {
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
  if (next.amount !== null)
    next.amount = Math.abs(next.amount); /* its type says which way it went */
  const isLinked = [...records.reimbursement.values()].some(
    (l) => l.expenseId === next.id || l.depositId === next.id,
  );
  const mayBeUnspent = patch.amount !== undefined || patch.type !== undefined;
  if (mayBeUnspent && !spentOn(next) && !isLinked && !patch.reimbursable) next.reimbursable = 0;

  const error = transactionError(next, before, patch, records);
  if (error) return { error };
  if (!id)
    return { id: next.id, edit: { op: "create", kind: "transaction", id: next.id, record: next } };
  const fields = Object.keys(next) as (keyof Transaction)[];
  const changed = fields.filter((field) => next[field] !== before[field]);
  if (!changed.length) return { id, edit: null };
  const only = Object.fromEntries(changed.map((field) => [field, next[field]])) as TransactionPatch;
  return { id, edit: { op: "update", kind: "transaction", id, patch: only } };
}
