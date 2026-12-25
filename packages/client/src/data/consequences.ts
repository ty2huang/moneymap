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

// What the server changes by itself when it saves these edits: it deletes the transactions,
// transfers and trades of a deleted account, the links of a deleted transaction, the values of a
// deleted asset and the subcategories of a deleted category, takes transactions out of deleted
// categories and deleted loans off their assets, and raises what's reimbursable to cover what's
// linked. Only for showing before the server answers. Sending them could overwrite what someone else
// saved meanwhile.
export function consequencesOf(edits: readonly Edit[], records: Records): Edit[] {
  const linkEdits = edits.filter((e) => e.kind === "reimbursement");
  if (!linkEdits.length && !edits.some((e) => e.op === "delete")) return [];

  const accountIds = deletedIds(edits, "account");
  const emptied = [...records.transaction.values()]
    .filter((t) => accountIds.has(t.accountId))
    .map(({ id }) => ({ op: "delete", kind: "transaction", id }) as const);
  const transactions = withEdits(records.transaction, [
    ...edits.filter((e) => e.kind === "transaction"),
    ...emptied,
  ]);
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
  return [
    ...emptied,
    ...unlinked,
    ...raised,
    ...ofDeletedAccounts(accountIds, records),
    ...ofDeletedAssets(edits, records),
    ...ofDeletedCategories(edits, records),
  ];
}

const deletedIds = (edits: readonly Edit[], kind: Edit["kind"]) =>
  new Set(edits.filter((e) => e.kind === kind && e.op === "delete").map(({ id }) => id));

function ofDeletedAccounts(accountIds: Set<string>, { transfer, trade, asset }: Records): Edit[] {
  if (!accountIds.size) return [];
  const isGone = (id: string | null) => id !== null && accountIds.has(id);
  const transfers = [...transfer.values()].filter((t) => isGone(t.fromId) || isGone(t.toId));
  const trades = [...trade.values()].filter((t) => isGone(t.accountId));
  const assets = [...asset.values()].filter((a) => isGone(a.loanId));
  return [
    ...transfers.map(({ id }): Edit => ({ op: "delete", kind: "transfer", id })),
    ...trades.map(({ id }): Edit => ({ op: "delete", kind: "trade", id })),
    ...assets.map(({ id }): Edit => ({ op: "update", kind: "asset", id, patch: { loanId: null } })),
  ];
}

function ofDeletedAssets(edits: readonly Edit[], { assetValue }: Records): Edit[] {
  const ids = deletedIds(edits, "asset");
  if (!ids.size) return [];
  return [...assetValue.values()]
    .filter((v) => ids.has(v.assetId))
    .map(({ id }): Edit => ({ op: "delete", kind: "assetValue", id }));
}

function ofDeletedCategories(edits: readonly Edit[], { category, transaction }: Records): Edit[] {
  const ids = deletedIds(edits, "category");
  if (!ids.size) return [];
  const subs = [...category.values()].filter((x) => x.parentId && ids.has(x.parentId));
  const subIds = new Set(subs.map((x) => x.id));
  const moved = [...transaction.values()].flatMap(({ id, categoryId }): Edit[] => {
    if (!categoryId || !(ids.has(categoryId) || subIds.has(categoryId))) return [];
    const patch = {
      categoryId: subIds.has(categoryId) ? null : (category.get(categoryId)?.parentId ?? null),
    };
    return [{ op: "update", kind: "transaction", id, patch }];
  });
  return [...subs.map(({ id }): Edit => ({ op: "delete", kind: "category", id })), ...moved];
}
