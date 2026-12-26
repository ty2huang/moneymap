import { groupOf } from "../data/accounts";
import type { Account, Records, Transfer } from "../data/model";
import type { ReportFilters } from "../lib/filters";
import { type Currency, centsText, money, type Total } from "../lib/money";

export interface TransferRow extends Transfer {
  isNew?: boolean;
  from: Account | null;
  to: Account | null;
}
export type TransferPatch = Partial<Omit<Transfer, "id">>;

export const NEW_ROW = "new";
export const ELSEWHERE = "Elsewhere";

// Unchanged rows stay the same objects, so only the others are drawn again.
export function makeRowBuilder() {
  let last = new Map<string, { of: Transfer; row: TransferRow }>();
  return (transfer: Records["transfer"], account: Records["account"]): TransferRow[] => {
    const next: typeof last = new Map();
    for (const of of transfer.values()) {
      const from = accountOf(account, of.fromId);
      const to = accountOf(account, of.toId);
      const old = last.get(of.id);
      const isSame = old?.of === of && old.row.from === from && old.row.to === to;
      next.set(of.id, isSame ? old : { of, row: { ...of, from, to } });
    }
    last = next;
    return [...next.values()].map((x) => x.row);
  };
}

export const accountOf = (account: Records["account"], id: string | null) =>
  (id && account.get(id)) || null;

type Sides = Pick<TransferRow, "from" | "to">;

export const isExchange = ({ from, to }: Sides) =>
  Boolean(from && to && from.currency !== to.currency);

export const sentIn = ({ from, to }: Sides, home: Currency) =>
  from?.currency ?? to?.currency ?? home;
export const receivedIn = ({ from, to }: Sides, home: Currency) =>
  to?.currency ?? from?.currency ?? home;

// Null if it's not known.
export const receivedOf = (row: TransferRow) => row.received ?? (isExchange(row) ? null : row.sent);

export interface Cost {
  what: "fee" | "interest";
  cents: number;
}

// What didn't arrive.
export function costOf(row: TransferRow): Cost | null {
  if (row.sent === null || row.received === null || isExchange(row)) return null;
  return { what: isLoan(row.to) ? "interest" : "fee", cents: row.sent - row.received };
}

const isLoan = (account: Account | null) => account !== null && groupOf(account) === "loan";

const idsOf = (accounts: readonly (Account | null)[]) =>
  accounts.flatMap((account) => account?.id ?? []);

const costFrom = (row: TransferRow, what: Cost["what"], payer: Account | null) => {
  const cost = costOf(row);
  return cost?.what === what && cost.cents ? idsOf([payer]) : [];
};

function loansPaid(row: TransferRow): string[] {
  const { from, to, sent, received } = row;
  const paid = isLoan(to) && (sent ?? received);
  const borrowed = isLoan(from) && ((to && receivedOf(row)) ?? sent);
  return idsOf([paid ? to : null, borrowed ? from : null]);
}

// They count a transfer for the same accounts as the server's reports do.
export const REPORT_FILTERS = {
  interest: { label: "Interest on", accountsOf: (row) => costFrom(row, "interest", row.to) },
  feePayer: {
    label: "Fee paid from",
    accountsOf: (row) => costFrom(row, "fee", row.from ?? row.to),
  },
  loan: { label: "Paid to or from", accountsOf: loansPaid },
} satisfies ReportFilters<TransferRow>;

// What a search looks through.
export function searchTexts(row: TransferRow, home: Currency): string[] {
  const received = receivedOf(row);
  return [
    row.from?.name ?? ELSEWHERE,
    row.to?.name ?? ELSEWHERE,
    row.description,
    ...(row.sent === null ? [] : [money(row.sent, sentIn(row, home)), centsText(row.sent)]),
    ...(received === null ? [] : [money(received, receivedIn(row, home)), centsText(received)]),
  ];
}

export function totalsOf(
  rows: readonly TransferRow[],
  // The only account that's shown, whose money then came in or went out.
  accountId: string | null,
  home: Currency,
): Total[] {
  const sent = (row: TransferRow) => ({ cents: row.sent ?? 0, currency: sentIn(row, home) });
  const received = (row: TransferRow) => ({
    cents: receivedOf(row) ?? 0,
    currency: receivedIn(row, home),
  });
  const loans = rows.filter(({ to }) => isLoan(to));
  const costs = rows.flatMap((row) => {
    const { cents = 0 } = costOf(row) ?? {};
    return cents ? [{ cents, currency: sentIn(row, home) }] : [];
  });
  return [
    ...(accountId
      ? [
          { label: "In", amounts: rows.filter(({ toId }) => toId === accountId).map(received) },
          { label: "Out", amounts: rows.filter(({ fromId }) => fromId === accountId).map(sent) },
        ]
      : [{ label: "Transferred", amounts: rows.map(sent) }]),
    ...(loans.length ? [{ label: "Loan principal", amounts: loans.map(received) }] : []),
    ...(costs.length ? [{ label: "Interest & fees", amounts: costs }] : []),
  ];
}
