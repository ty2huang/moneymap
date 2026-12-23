import { METHODS } from "../data/assets";
import type { Kind, RecordTypes, SavedRecord } from "../data/model";
import type { HistoryEntry, RecordHistory } from "../data/reports";
import { fmtDate } from "../lib/dates";
import { money } from "../lib/money";
import { type Context, differencesOf } from "./fields";

export interface Line {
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
    const lines = folds.flatMap((fold) =>
      fold === own ? ownLines(fold, context) : partLines(recordId, fold, context),
    );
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
    ? differencesOf(after.kind, before.record as RecordTypes[Kind], after.record, context)
    : [];

// About a record that belongs to this one.
function partLines(recordId: string, { first, last }: Fold, context: Context): Line[] {
  const was = first.before && partText(recordId, first.before, context);
  const is = last.after && partText(recordId, last.after, context);
  if (was && is && was.label === is.label) {
    return was.text === is.text ? [] : [{ label: is.label, from: was.text, to: is.text }];
  }
  return [
    ...(was ? [{ label: was.label, from: was.text }] : []),
    ...(is ? [{ label: is.label, to: is.text }] : []),
  ];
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
