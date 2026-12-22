/* What a transaction can be linked to, and saving which ones are. */
import type { Edit, Records, Transaction } from "../data/model";
import { uuidv7 } from "../lib/uuid";
import type { TransactionRow } from "./rows";

export interface LinkOption extends TransactionRow {
  /** The amount already linked between the two. */
  here: number;
  /** The most that could be. */
  free: number;
  /** What's still owed on an expense, or left of a deposit. */
  expected: number;
}

/** Deposits for an expense, or expenses for a deposit, in the same currency. */
export function linkOptions(
  t: TransactionRow,
  rows: readonly TransactionRow[],
  links: Records["reimbursement"],
): LinkOption[] {
  const here = new Map<string, number>();
  for (const { expenseId, depositId, amount } of links.values()) {
    if (expenseId === t.id) here.set(depositId, amount);
    if (depositId === t.id) here.set(expenseId, amount);
  }
  return rows
    .filter((x) => x.amount && x.type !== t.type && x.currency === t.currency)
    .map((x) => {
      const linkedHere = here.get(x.id) ?? 0;
      const free = (x.amount ?? 0) - x.linked + linkedHere;
      const owed = Math.max(0, x.reimbursable - x.linked + linkedHere);
      return { ...x, here: linkedHere, free, expected: x.type === "expense" ? owed : free };
    });
}

/**
 * The edits that leave a transaction with only these links. picked: the amount for each transaction on the other side. Being
 * paid back more than expected raises the expected amount.
 */
export function planLinks(
  t: Transaction,
  picked: ReadonlyMap<string, number>,
  { reimbursement, transaction }: Records,
): Edit[] {
  const isExpense = t.type === "expense";
  const lowered: Edit[] = [];
  const raised: Edit[] = [];
  const paidBack = new Map<string, number>(); /* by expense, once this is saved */
  const existing = new Map<string, { id: string; amount: number }>();
  for (const link of reimbursement.values()) {
    const isOurs = (isExpense ? link.expenseId : link.depositId) === t.id;
    const other = isExpense ? link.depositId : link.expenseId;
    const amount = isOurs ? (picked.get(other) ?? 0) : link.amount;
    paidBack.set(link.expenseId, (paidBack.get(link.expenseId) ?? 0) + amount);
    if (!isOurs) continue;
    existing.set(other, link);
    if (!amount) lowered.push({ op: "delete", kind: "reimbursement", id: link.id });
    else if (amount !== link.amount) {
      const edits = amount < link.amount ? lowered : raised;
      edits.push({ op: "update", kind: "reimbursement", id: link.id, patch: { amount } });
    }
  }
  for (const [other, amount] of picked) {
    if (existing.has(other) || !amount) continue;
    const [expenseId, depositId] = isExpense ? [t.id, other] : [other, t.id];
    const id = uuidv7();
    paidBack.set(expenseId, (paidBack.get(expenseId) ?? 0) + amount);
    raised.push({
      op: "create",
      kind: "reimbursement",
      id,
      record: { id, expenseId, depositId, amount },
    });
  }
  const expenses: Edit[] = [...paidBack].flatMap(([id, total]) => {
    const expense = transaction.get(id);
    const isTouched = isExpense ? id === t.id : picked.has(id);
    if (!expense || !isTouched || expense.reimbursable >= total) return [];
    return [{ op: "update", kind: "transaction", id, patch: { reimbursable: total } }];
  });
  return [...lowered, ...expenses, ...raised]; /* in an order that never breaks a rule on the way */
}
