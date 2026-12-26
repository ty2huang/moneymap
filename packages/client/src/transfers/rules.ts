import { type Plan, planOf } from "../data/edits";
import { planForm } from "../data/formEdit";
import type { Records, Transfer } from "../data/model";
import { dateOn, dateParts, daysSince } from "../lib/dates";
import { money } from "../lib/money";
import { uuidv7 } from "../lib/uuid";
import { accountOf, isExchange, sentIn, type TransferPatch, type TransferRow } from "./rows";

// The same rules as the server's, which has the last word, except that it also takes a transfer
// without accounts. Checking here gives a reason right away, so change both together.
export function transferError(t: Transfer, { account, transfer }: Records): string | null {
  const saved = transfer.get(t.id);
  const from = accountOf(account, t.fromId);
  const to = accountOf(account, t.toId);
  if (!from && !to) return "Choose at least one account.";
  if (from && from === to) return "Choose two different accounts.";
  const disabled = [from, to].find(
    (a) => a?.disabledOn && a.id !== saved?.fromId && a.id !== saved?.toId,
  );
  if (disabled) return `${disabled.name} is disabled.`;
  if (t.receivedOn < t.date) return "It can’t arrive before it was sent.";
  if (t.received === null || isExchange({ from, to })) return null;
  const currency = sentIn({ from, to }, "CAD");
  if (t.sent !== null && t.received > t.sent) {
    return `More can’t arrive (${money(t.received, currency)}) than was sent (${money(t.sent, currency)}).`;
  }
  return null;
}

function daysAfter(date: string, days: number) {
  const [y, m, d] = dateParts(date);
  return dateOn(y, m, d + days);
}

export function planEdit(
  id: string | null,
  from: Omit<Transfer, "id">,
  patch: TransferPatch,
  records: Records,
): Plan {
  const before: Transfer = {
    id: id ?? uuidv7(),
    date: from.date,
    receivedOn: from.receivedOn,
    fromId: from.fromId,
    toId: from.toId,
    sent: from.sent,
    received: from.received,
    description: from.description,
  };
  const next = { ...before, ...patch };
  if (patch.date && patch.receivedOn === undefined) {
    next.receivedOn = daysAfter(patch.date, daysSince(before.date, before.receivedOn));
  }
  const sides = {
    from: accountOf(records.account, next.fromId),
    to: accountOf(records.account, next.toId),
  };
  // An amount in the old currency would be wrong in the new one.
  const was = {
    from: accountOf(records.account, before.fromId),
    to: accountOf(records.account, before.toId),
  };
  if (patch.received === undefined && isExchange(sides) !== isExchange(was)) next.received = null;
  if (!isExchange(sides) && next.received === next.sent) next.received = null;

  const error = transferError(next, records);
  return error ? { error } : planOf("transfer", id === null, before, next);
}

export const planFormEdit = (opened: TransferRow, values: TransferPatch, records: Records): Plan =>
  opened.isNew
    ? planEdit(null, opened, values, records)
    : planForm(
        {
          kind: "transfer",
          noun: "transfer",
          opened,
          values,
          alongWith: (changed) => [
            ...("date" in changed ? (["receivedOn"] as const) : []),
            ...("fromId" in changed || "toId" in changed ? (["received"] as const) : []),
          ],
          planEdit: (from, patch) => planEdit(opened.id, from, patch, records),
        },
        records,
      );
