import { ACCOUNT_GROUPS, groupOf, sameAccountName } from "@moneymap/client/data/accounts";
import type { Account } from "@moneymap/client/data/model";
import { fmtDate, parseDate } from "@moneymap/client/lib/dates";
import type { Column, Option, Parsed, SheetRow } from "./types";

export const Ghost = ({ text }: { text: string }) => <span className="ghost">{text}</span>;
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

export const accountOptions = <P,>(
  accounts: Account[],
  currentId: string | null,
  patchOf: (accountId: string) => P,
): Option<P>[] =>
  ACCOUNT_GROUPS.flatMap(({ group, label }) =>
    accounts
      .filter((a) => groupOf(a) === group && (!a.disabledOn || a.id === currentId))
      .map((a) => ({
        label: a.name,
        group: label,
        meta: [a.institution, a.last4 && `••${a.last4}`].filter(Boolean).join(" · "),
        patch: patchOf(a.id),
        isCurrent: a.id === currentId,
      })),
  );

export function parseAccount<P>(
  accounts: Account[],
  text: string,
  currentId: string | null,
  patchOf: (accountId: string) => P,
): Parsed<P> {
  const matches = accounts.filter((a) => sameAccountName(a.name, text));
  const [account] = matches;
  if (!account) return { error: `There’s no account called “${text}”.` };
  if (matches.length > 1) {
    return { error: `More than one account is called “${text}”. Give each a different name.` };
  }
  if (account.disabledOn && account.id !== currentId) {
    return { error: `${account.name} is disabled.` };
  }
  return { patch: patchOf(account.id) };
}
