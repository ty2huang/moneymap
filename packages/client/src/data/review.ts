import { centsText } from "../lib/money";
import { e8Text } from "../lib/shares";
import type { UnsavedCommit } from "./client";
import type { Edit, Records } from "./model";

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

export function describeCommit(commit: UnsavedCommit, records: Records | null): string {
  return commit.edits
    .map((edit, index) => describeEdit(edit, records, commit.deleted?.[index]))
    .join("\n\n");
}

function describeEdit(edit: Edit, records: Records | null, deleted: object | undefined): string {
  const current = records?.[edit.kind].get(edit.id);
  const action = { create: "Add", update: "Edit", delete: "Delete" }[edit.op];
  const lines = [`${action} ${words(edit.kind)}`];
  if (records && edit.op !== "create") {
    if (!current) lines.push("No matching record");
    else {
      const label = [
        "date",
        "name",
        "payee",
        "symbol",
        "description",
        "amount",
        "accountId",
      ].flatMap((field) => {
        const value = Reflect.get(current, field);
        return value == null || value === "" ? [] : [display(field, value, records)];
      });
      if (label.length) lines.push(label.join(" · "));
    }
  }
  if (edit.op === "create" && current)
    lines.push("This record already exists. Check it before adding another.");
  const fields =
    edit.op === "create"
      ? edit.record
      : edit.op === "update"
        ? edit.patch
        : (edit.expected ?? deleted);
  if (edit.op === "delete" && fields)
    lines.push(current ? "Current → original when deleted" : "Original when deleted");
  for (const [field, value] of Object.entries(fields ?? {})) {
    if (field === "id") continue;
    const before = current ? Reflect.get(current, field) : undefined;
    const from = before === undefined ? "" : `${display(field, before, records)} → `;
    lines.push(`${words(field)}  ${from}${display(field, value, records)}`);
  }
  lines.push(edit.id);
  return lines.join("\n");
}
