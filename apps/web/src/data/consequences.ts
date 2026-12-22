import type { Edit, Records } from "./model";

type EditOf<T> =
  | { op: "create"; id: string; record: T }
  | { op: "update"; id: string; patch: Partial<T> }
  | { op: "delete"; id: string };

function withEdits<T>(records: ReadonlyMap<string, T>, edits: readonly EditOf<T>[]) {
  const next = new Map(records);
  for (const edit of edits) {
    if (edit.op === "create") next.set(edit.id, edit.record);
    else if (edit.op === "delete") next.delete(edit.id);
    else {
      const record = next.get(edit.id);
      if (record) next.set(edit.id, { ...record, ...edit.patch });
    }
  }
  return next;
}

// What the server changes by itself when it saves these edits: it deletes the links of a deleted
// transaction, and raises what's reimbursable to cover what's linked. Only for showing before the
// server answers. Sending them could overwrite what someone else saved meanwhile.
export function consequencesOf(edits: readonly Edit[], records: Records): Edit[] {
  const linkEdits = edits.filter((e) => e.kind === "reimbursement");
  if (!linkEdits.length && !edits.some((e) => e.op === "delete")) return [];
  const transactions = withEdits(
    records.transaction,
    edits.filter((e) => e.kind === "transaction"),
  );
  const links = withEdits(records.reimbursement, linkEdits);

  const unlinked = [...links]
    .filter(([, l]) => !transactions.has(l.expenseId) || !transactions.has(l.depositId))
    .map(([id]): Edit => ({ op: "delete", kind: "reimbursement", id }));

  const expenseIds = new Set(linkEdits.flatMap(({ id }) => links.get(id)?.expenseId ?? []));
  const linked = new Map<string, number>();
  for (const { expenseId, amount } of links.values()) {
    if (expenseIds.has(expenseId)) linked.set(expenseId, (linked.get(expenseId) ?? 0) + amount);
  }
  const raised = [...linked].flatMap(([id, reimbursable]): Edit[] => {
    const expense = transactions.get(id);
    if (!expense || expense.reimbursable >= reimbursable) return [];
    return [{ op: "update", kind: "transaction", id, patch: { reimbursable } }];
  });
  return [...unlinked, ...raised];
}
