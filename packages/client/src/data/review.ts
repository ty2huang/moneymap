import { centsText } from "../lib/money";
import { e8Text } from "../lib/shares";
import type { HouseholdState, UnsavedCommit } from "./client";
import type { Edit, Member, Records } from "./model";

// Only compare against the server once the local overlay is gone.
export const recordsForReview = (s: HouseholdState) =>
  s.status === "live" && !s.syncing && s.unsaved === s.review.length ? s.records : null;

export const reviewHelp =
  "MoneyMap couldn’t confirm this save against the current records. Check what’s there and enter any missing changes yourself. Removing this copy won’t change the household’s records.";

const moneyFields = new Set([
  "amount",
  "reimbursable",
  "startBalance",
  "creditLimit",
  "sent",
  "received",
  "fee",
  "purchasePrice",
  "soldPrice",
  "value",
  "lifetimeLeft",
]);

const words = (name: string) => name.replace(/[A-Z]/g, (letter) => ` ${letter.toLowerCase()}`);

function display(field: string, value: unknown, records: Records | null): string {
  if (value == null || value === "") return "blank";
  if (typeof value === "number") {
    if (moneyFields.has(field)) return centsText(value);
    if (field === "shares" || field === "price") return e8Text(value);
    if (field === "interestRate") return `${value / 1000}%`;
  }
  if (records && typeof value === "string" && field.endsWith("Id")) {
    if (field === "expenseId" || field === "depositId") {
      const transaction = records.transaction.get(value);
      if (transaction) return `${words(field.slice(0, -2))} · ${recordLabel(transaction, records)}`;
    }
    const linked =
      records.account.get(value) ?? records.category.get(value) ?? records.asset.get(value);
    if (linked) return linked.name;
  }
  if (Array.isArray(value))
    return value.map((id) => display("categoryId", id, records)).join(", ") || "none";
  return String(value);
}

export const waitingForReview =
  "Waiting for the home server to confirm the latest records before comparing these changes.";

// Display only. Sending snapshots as expected values would change which edits the server accepts.
export function reviewDetails(edits: readonly Edit[], records: Records) {
  const deleted: Record<number, { id: string }> = {};
  const originalLabels: Record<number, string> = {};
  const roomMembers: Record<number, string> = {};
  edits.forEach(({ op, kind, id }, index) => {
    if (op === "create") return;
    const record = records[kind].get(id);
    if (!record) return;
    if ("userId" in record) roomMembers[index] = record.userId;
    if (op === "delete") deleted[index] = record;
    if (op === "update" || kind === "reimbursement")
      originalLabels[index] = recordLabel(record, records);
  });
  return {
    ...(Object.keys(deleted).length && { deleted }),
    ...(Object.keys(originalLabels).length && { originalLabels }),
    ...(Object.keys(roomMembers).length && { roomMembers }),
  };
}

function recordLabel(record: object, records: Records): string {
  return [
    "date",
    "asOf",
    "name",
    "payee",
    "symbol",
    "exchange",
    "currency",
    "description",
    "amount",
    "accountId",
    "assetId",
    "fromId",
    "toId",
    "expenseId",
    "depositId",
    "plan",
  ]
    .flatMap((field) => {
      const value = Reflect.get(record, field);
      return value == null || value === "" ? [] : [display(field, value, records)];
    })
    .join(" · ");
}

export function describeCommit(
  commit: UnsavedCommit,
  records: Records | null,
  people: readonly Member[] = [],
): string {
  return commit.edits
    .map((edit, index) => describeEdit(edit, index, commit, records, people))
    .join("\n\n");
}

function describeEdit(
  edit: Edit,
  index: number,
  commit: UnsavedCommit,
  records: Records | null,
  people: readonly Member[],
): string {
  const originalLabel = commit.originalLabels?.[index];
  const current = records?.[edit.kind].get(edit.id);
  const action = { create: "Add", update: "Edit", delete: "Delete" }[edit.op];
  const lines = [`${action} ${words(edit.kind)}`];
  if (edit.kind === "roomEntry") {
    const userId =
      commit.roomMembers?.[index] ??
      (edit.op === "create" ? edit.record.userId : records?.roomEntry.get(edit.id)?.userId);
    if (userId) {
      const member = people.find((p) => p.userId === userId);
      lines.push(member ? `${member.name} (${userId})` : userId);
    }
  }
  if (records && edit.op !== "create") {
    if (!current) lines.push("No matching record");
    else {
      const label = recordLabel(current, records);
      if (label) lines.push(label);
    }
  }
  if (edit.op === "update" && !current && originalLabel)
    lines.push(`Original record · ${originalLabel}`, "Attempted changes");
  if (edit.op === "delete" && originalLabel) lines.push(`Original record · ${originalLabel}`);
  if (edit.op === "create" && current)
    lines.push("This record already exists. Check it before adding another.");
  const fields =
    edit.op === "create"
      ? edit.record
      : edit.op === "update"
        ? edit.patch
        : (edit.expected ?? commit.deleted?.[index]);
  if (edit.op === "delete" && fields)
    lines.push(current ? "Current → original when deleted" : "Original when deleted");
  for (const [field, value] of Object.entries(fields ?? {})) {
    if (field === "id") continue;
    const before = current ? Reflect.get(current, field) : undefined;
    const from = before === undefined ? "" : `${display(field, before, records)} → `;
    lines.push(
      `${words(field)}  ${from}${display(field, value, edit.op === "delete" ? null : records)}`,
    );
  }
  lines.push(edit.id);
  return lines.join("\n");
}
