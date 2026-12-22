/* Columns and cells that more than one spreadsheet page uses. */
import type { Account, AccountGroup } from "../data/model";
import { fmtDate, parseDate } from "../lib/dates";
import type { Column, Option, Parsed, SheetRow } from "./types";

export const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Hints in the blank row. */
export const Ghost = ({ text }: { text: string }) => <span className="ghost">{text}</span>;
/** Something still to fill in. */
export const Need = ({ text }: { text: string }) => <span className="cell-need">{text}</span>;
export const Clipped = ({ text }: { text: string }) => <span title={text}>{text}</span>;

export function dateColumn<R extends SheetRow>(): Column<R, { date?: string }> {
  return {
    key: "date",
    label: "Date",
    width: 106,
    isDate: true,
    render: (row) => (row.isNew ? <Ghost text={fmtDate(row.date)} /> : fmtDate(row.date)),
    text: (row) => row.date,
    parse(text) {
      const date = parseDate(text);
      return date
        ? { patch: { date } }
        : { error: `“${text}” isn’t a date. Try Dec 5 or 2026-12-05.` };
    },
    clear: () => null,
    required: "The date can’t be empty.",
    filter: { date: (row) => row.date },
    sortBy: (row) => row.date,
  };
}

export const ACCOUNT_GROUPS: [AccountGroup, string][] = [
  ["cash", "Cash & deposits"],
  ["investment", "Investments"],
  ["credit", "Credit cards"],
  ["loan", "Loans & lines of credit"],
];

/** Accounts for a dropdown, by group, without the disabled ones. */
export const accountOptions = (
  accounts: Account[],
  currentId: string,
): Option<{ accountId: string }>[] =>
  ACCOUNT_GROUPS.flatMap(([group, label]) =>
    accounts
      .filter((a) => a.group === group && (!a.disabled || a.id === currentId))
      .map((a) => ({
        label: a.name,
        group: label,
        meta: a.institution,
        patch: { accountId: a.id },
        isCurrent: a.id === currentId,
      })),
  );

/** Reads an account's name or last 4 digits. */
export function parseAccount(accounts: Account[], text: string): Parsed<{ accountId: string }> {
  const account = accounts.find((a) => same(a.name, text) || (a.last4 && a.last4 === text));
  if (!account) return { error: `There’s no account called “${text}”.` };
  if (account.disabled) return { error: `${account.name} is disabled.` };
  return { patch: { accountId: account.id } };
}
