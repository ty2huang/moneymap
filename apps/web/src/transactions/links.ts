import type { Edit, Records, Reimbursement, Transaction } from "../data/model";
import { uuidv7 } from "../lib/uuid";
import type { TransactionRow } from "./rows";

export interface LinkOption extends TransactionRow {
  link: Reimbursement | undefined;
  here: number;
  free: number;
  expected: number;
}

export interface LinkChange {
  otherId: string;
  before: Reimbursement | undefined;
  amount: number;
}

export function linkOptions(
  t: TransactionRow,
  rows: readonly TransactionRow[],
  links: Records["reimbursement"],
): LinkOption[] {
  const linked = linksByOther(t, links);
  return rows
    .filter((x) => x.amount && x.type !== t.type && x.currency === t.currency)
    .map((x) => {
      const link = linked.get(x.id);
      const here = link?.amount ?? 0;
      const free = (x.amount ?? 0) - x.linked + here;
      const owed = Math.max(0, x.reimbursable - x.linked + here);
      return { ...x, link, here, free, expected: x.type === "expense" ? owed : free };
    });
}

function linksByOther({ id }: Transaction, links: Records["reimbursement"]) {
  const found = new Map<string, Reimbursement>();
  for (const link of links.values()) {
    if (link.expenseId === id) found.set(link.depositId, link);
    if (link.depositId === id) found.set(link.expenseId, link);
  }
  return found;
}

// Someone else may have changed the same links since `before`. Every edit says what it expects to
// find, so that the server refuses it instead of undoing their change.
export function planLinks(
  t: Transaction,
  changes: readonly LinkChange[],
  { reimbursement, transaction }: Records,
): Edit[] {
  const isExpense = t.type === "expense";
  const current = linksByOther(t, reimbursement);
  const lowered: Edit[] = [];
  const raised: Edit[] = [];
  const added = new Map<string, number>();
  for (const { otherId, before, amount } of changes) {
    const now = current.get(otherId)?.amount ?? 0;
    if (amount === now) continue;
    const [expenseId, depositId] = isExpense ? [t.id, otherId] : [otherId, t.id];
    added.set(expenseId, (added.get(expenseId) ?? 0) + amount - now);

    const link = current.get(otherId) ?? before;
    const expected = { amount: before?.amount ?? 0 };
    if (!link) {
      const id = uuidv7();
      const record = { id, expenseId, depositId, amount };
      raised.push({ op: "create", kind: "reimbursement", id, record });
    } else if (!amount) {
      const { id } = link;
      lowered.push({ op: "delete", kind: "reimbursement", id, expected: { ...link, ...expected } });
    } else {
      const edits = amount < now ? lowered : raised;
      edits.push({ op: "update", kind: "reimbursement", id: link.id, patch: { amount }, expected });
    }
  }

  const paidBack = new Map<string, number>();
  for (const { expenseId, amount } of reimbursement.values()) {
    paidBack.set(expenseId, (paidBack.get(expenseId) ?? 0) + amount);
  }
  const expenses: Edit[] = [...added].flatMap(([id, more]) => {
    const reimbursable = (paidBack.get(id) ?? 0) + more;
    const expense = transaction.get(id);
    if (!expense || expense.reimbursable >= reimbursable) return [];
    return [{ op: "update", kind: "transaction", id, patch: { reimbursable } }];
  });
  // The server checks its rules after each edit, and this order never breaks one on the way.
  return [...lowered, ...expenses, ...raised];
}
