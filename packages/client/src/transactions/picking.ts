import type { CategoryBook } from "../categories/book";
import { fmtDate } from "../lib/dates";
import { centsText, money, parseMoney } from "../lib/money";
import { numberError } from "../lib/typedNumber";
import type { LinkChange, LinkOption } from "./links";
import type { TransactionRow } from "./rows";

// The id of a built-in category.
export const REFUNDS = "income.refunds";

// What's typed for each transaction that's ticked, by its id.
export type Picked = ReadonlyMap<string, string>;

export interface PickingContext {
  row: TransactionRow;
  // From when it opened, so that saving can tell this person's changes from other people's.
  options: readonly LinkOption[];
  canEdit: boolean;
  accountName: (id: string) => string;
  book: CategoryBook;
}

const amountOf = (text: string) => Math.max(0, parseMoney(text)?.cents ?? 0);
const totalOf = (picked: Picked) =>
  [...picked.values()].reduce((sum, text) => sum + amountOf(text), 0);
const targetOf = ({ type, reimbursable, amount }: TransactionRow) =>
  (type === "expense" && reimbursable) || (amount ?? 0);

export const pickedAlready = (options: readonly LinkOption[]): Picked =>
  new Map(options.filter((x) => x.here).map((x) => [x.id, centsText(x.here)]));

// An empty text still ticks it, so that the amount can be typed next.
export function withPick(picked: Picked, id: string, text: string | null): Picked {
  const next = new Map(picked);
  if (text === null) next.delete(id);
  else next.set(id, text);
  return next;
}

// As much as is still needed, or empty if nothing is.
export function suggestedAmount(row: TransactionRow, picked: Picked, option: LinkOption): string {
  const needed = Math.max(0, targetOf(row) - totalOf(picked));
  const cents = Math.min(needed, option.expected || option.free);
  return cents ? centsText(cents) : "";
}

export const isExactMatch = (row: TransactionRow, option: LinkOption) =>
  !option.here && option.expected === targetOf(row) - row.linked;

export const aboutLinked = (row: TransactionRow, accountName: PickingContext["accountName"]) =>
  [fmtDate(row.date), row.description, accountName(row.accountId)].filter(Boolean).join(" · ");

export function listedOptions(
  { row, options, canEdit, accountName, book }: PickingContext,
  picked: Picked,
  search: string,
  // Even those that probably have nothing to do with it.
  isAll: boolean,
): LinkOption[] {
  const isExpense = row.type === "expense";
  const isLikely = (x: LinkOption) => {
    if (picked.has(x.id) || x.here) return true;
    if (!x.expected || !canEdit) return false;
    const isRefund = book.categoryOf(x.categoryId)?.id === REFUNDS;
    return !isExpense || x.linked > 0 || !x.categoryId || isRefund;
  };
  const query = search.trim().toLowerCase();
  const isFound = (x: LinkOption) =>
    [x.payee, x.description, accountName(x.accountId), money(x.amount ?? 0, x.currency)].some(
      (text) => text.toLowerCase().includes(query),
    );
  return options
    .filter((x) => (isAll || isLikely(x)) && (x.free > 0 || x.here) && isFound(x))
    .sort(
      (a, b) =>
        Number(b.here > 0) - Number(a.here > 0) ||
        Number(isExactMatch(row, b)) - Number(isExactMatch(row, a)) ||
        b.date.localeCompare(a.date),
    );
}

export function leftText(row: TransactionRow, option: LinkOption): string {
  const m = (cents: number) => money(cents, row.currency);
  if (row.type === "expense") return `${m(option.expected)} available`;
  return option.reimbursable ? `${m(option.expected)} owed back` : `${m(option.free)} spent`;
}

export interface PickingTexts {
  title: string;
  others: string;
  empty: string;
}

export function pickingTexts({ type }: TransactionRow, canEdit: boolean): PickingTexts {
  const isExpense = type === "expense";
  const others = isExpense ? "income" : "expenses";
  if (!canEdit) {
    const title = isExpense ? "Reimbursements" : "What this pays back";
    return { title, others, empty: "Nothing is linked yet." };
  }
  return isExpense
    ? {
        title: "Link reimbursements",
        others,
        empty:
          "No reimbursements are waiting to be linked. When the money arrives, add it as income, then link it here.",
      }
    : {
        title: "What does this pay back?",
        others,
        empty:
          "Nothing is owed back right now. Show all expenses to pick an expense that isn’t marked reimbursable yet.",
      };
}

export interface PickingSummary {
  // How much of it is linked, from 0 to 1.
  share: number;
  parts: { label: string; cents: number; tone: "" | "owed" | "done" | "over" }[];
}

export function summaryOf(row: TransactionRow, picked: Picked): PickingSummary {
  const total = totalOf(picked);
  const target = targetOf(row);
  const rest = target - total;
  const share = target ? Math.min(1, total / target) : 0;
  if (row.type === "expense") {
    return {
      share,
      parts: [
        { label: "Reimbursable", cents: Math.max(target, total), tone: "" },
        { label: "Paid back", cents: total, tone: "" },
        { label: "Still owed", cents: Math.max(0, rest), tone: rest > 0 ? "owed" : "done" },
      ],
    };
  }
  return {
    share,
    parts: [
      { label: "Received", cents: target, tone: "" },
      { label: "Linked", cents: total, tone: "" },
      rest < 0
        ? { label: "Too much", cents: -rest, tone: "over" }
        : { label: "Not linked", cents: rest, tone: rest ? "" : "done" },
    ],
  };
}

export function readPicked(
  { row, options }: Pick<PickingContext, "row" | "options">,
  picked: Picked,
): { changes: LinkChange[] } | { problem: { id: string; message: string } } {
  const isExpense = row.type === "expense";
  const size = row.amount ?? 0;
  const m = (cents: number) => money(cents, row.currency);
  const fail = (id: string, message: string) => ({ problem: { id, message } });
  for (const [id, text] of picked) {
    const free = options.find((x) => x.id === id)?.free ?? 0;
    if (!amountOf(text)) return fail(id, numberError(text, "Enter how much, or untick it."));
    if (amountOf(text) > free) {
      const isLeft = isExpense ? "of this deposit is available" : "of this can still be paid back";
      return fail(id, `Only ${m(free)} ${isLeft}.`);
    }
  }
  const total = totalOf(picked);
  const last = [...picked.keys()].at(-1);
  if (last && total > size) {
    const what = isExpense ? "you spent" : "you received";
    return fail(last, `These add up to ${m(total)}, more than the ${m(size)} ${what}.`);
  }
  const changes = options.map(({ id, link }) => ({
    otherId: id,
    before: link,
    amount: amountOf(picked.get(id) ?? ""),
  }));
  return { changes: changes.filter(({ before, amount }) => amount !== (before?.amount ?? 0)) };
}
