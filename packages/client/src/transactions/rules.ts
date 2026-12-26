import { type Plan, planOf } from "../data/edits";
import { planForm } from "../data/formEdit";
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

export const planFormEdit = (
  opened: TransactionRow,
  values: TransactionPatch,
  records: Records,
): Plan =>
  opened.isNew
    ? planEdit(null, opened, values, records)
    : planForm(
        {
          kind: "transaction",
          noun: "transaction",
          opened,
          values,
          planEdit: (from, patch) => planEdit(opened.id, from, patch, records),
        },
        records,
      );
