import { METHODS } from "../data/assets";
import type { Kind, RecordTypes, SavedRecord } from "../data/model";
import type { HistoryEntry, RecordHistory } from "../data/reports";
import { fmtDate } from "../lib/dates";
import { money } from "../lib/money";
import { type Context, differencesOf } from "./fields";

export interface Line {
  // Labels can repeat, such as for two reimbursements from the same person.
  id: string;
  label: string;
  // Left out for something that was added, and empty for something that was blank.
  from?: string;
  // Left out for something that was removed.
  to?: string;
}

export interface HistoryEvent {
  id: number;
  userId: string;
  // When the last of it was saved.
  at: Date;
  what: "added" | "changed" | "deleted" | "restored";
  lines: Line[];
}

// Someone filling in a row saves each cell, which reads better as one event.
const PAUSE_MS = 10 * 60_000;

interface Fold {
  id: string;
  first: HistoryEntry;
  last: HistoryEntry;
}

const idOf = ({ before, after }: HistoryEntry) => (after ?? before)?.id;

// Oldest first in, and oldest first out.
function inEvents(entries: readonly HistoryEntry[]): HistoryEntry[][] {
  const events: HistoryEntry[][] = [];
  for (const entry of entries) {
    const event = events.at(-1);
    const last = event?.at(-1);
    const isSame =
      last?.userId === entry.userId && entry.at.getTime() - last.at.getTime() < PAUSE_MS;
    if (event && isSame) event.push(entry);
    else events.push([entry]);
  }
  return events;
}

function folded(entries: readonly HistoryEntry[]): Fold[] {
  const folds = new Map<string, Fold>();
  for (const entry of entries) {
    const id = idOf(entry);
    if (id === undefined) continue;
    const fold = folds.get(id);
    if (fold) fold.last = entry;
    else folds.set(id, { id, first: entry, last: entry });
  }
  return [...folds.values()];
}

// The newest first, like the entries.
export function eventsOf(
  recordId: string,
  { entries, hasOlder }: RecordHistory,
  context: Context,
): HistoryEvent[] {
  // The first entry of all is the one that added the record. Without it, one that seems to do that
  // came after a deletion.
  let wasDeleted = hasOlder;
  const events = inEvents([...entries].reverse()).flatMap((event, id): HistoryEvent[] => {
    const last = event.at(-1);
    if (!last) return [];
    const folds = folded(event);
    const own = folds.find((fold) => fold.id === recordId);
    let what: HistoryEvent["what"] = "changed";
    if (own && !own.last.after) what = "deleted";
    else if (own && !own.first.before) what = wasDeleted ? "restored" : "added";
    if (own) wasDeleted = !own.last.after;
    const lines = [
      ...(own ? ownLines(own, context) : []),
      ...partLines(
        recordId,
        folds.filter((fold) => fold !== own),
        context,
      ),
    ];
    if (what === "changed" && !lines.length) return [];
    return [{ id, userId: last.userId, at: last.at, what, lines }];
  });
  return events.reverse();
}

function ownLines({ first, last }: Fold, context: Context): Line[] {
  if (!last.after) return [];
  if (first.before) return linesBetween(first.before, last.after, context);
  // Filling in the rest of a new record is part of adding it.
  const created = first.after;
  return created ? linesBetween(created, last.after, context).filter(({ from }) => from) : [];
}

const linesBetween = (before: SavedRecord, after: SavedRecord, context: Context): Line[] =>
  before.kind === after.kind
    ? differencesOf(after.kind, before.record as RecordTypes[Kind], after.record, context).map(
        ({ field, ...line }) => ({ id: field, ...line }),
      )
    : [];

interface Part {
  id: string;
  label: string;
  text: string;
}

// About the records that belong to this one.
function partLines(recordId: string, folds: readonly Fold[], context: Context): Line[] {
  const partOf = (id: string, saved: SavedRecord | null): Part[] => {
    const part = saved && partText(recordId, saved, context);
    return part ? [{ id, ...part }] : [];
  };
  const lines: Line[] = [];
  const removed: Part[] = [];
  const added: Part[] = [];
  const pair = (was: Part, is: Part) => {
    if (was.text !== is.text)
      lines.push({ id: is.id, label: is.label, from: was.text, to: is.text });
  };
  for (const { id, first, last } of folds) {
    const [was] = partOf(id, first.before);
    const [is] = partOf(id, last.after);
    if (was && is && was.label === is.label) pair(was, is);
    else {
      if (was) removed.push(was);
      if (is) added.push(is);
    }
  }
  // Linking something again makes a new record for the same link.
  for (const was of removed) {
    const at = added.findIndex(({ label }) => label === was.label);
    const [is] = at < 0 ? [] : added.splice(at, 1);
    if (is) pair(was, is);
    else lines.push({ id: `${was.id} removed`, label: was.label, from: was.text });
  }
  return [...lines, ...added.map(({ id, label, text }) => ({ id, label, to: text }))];
}

function partText(
  recordId: string,
  saved: SavedRecord,
  { records, home }: Context,
): { label: string; text: string } | null {
  if (saved.kind === "assetValue") {
    const { date, value, method } = saved.record;
    return {
      label: `Value on ${fmtDate(date)}`,
      text: `${money(value, home)}, ${METHODS[method].toLowerCase()}`,
    };
  }
  if (saved.kind === "reimbursement") {
    const { expenseId, depositId, amount } = saved.record;
    const isExpense = expenseId === recordId;
    const own = records.transaction.get(recordId);
    const other = records.transaction.get(isExpense ? depositId : expenseId);
    const name = other ? other.payee || "a transaction without a name" : "a deleted transaction";
    const currency = records.account.get((own ?? other)?.accountId ?? "")?.currency ?? home;
    return {
      label: `Reimbursement ${isExpense ? "from" : "for"} ${name}`,
      text: money(amount, currency),
    };
  }
  return null;
}
