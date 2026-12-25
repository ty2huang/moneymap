import { groupOf } from "@moneymap/client/data/accounts";
import type { Account, Records, Transfer } from "@moneymap/client/data/model";
import type { Currency } from "@moneymap/client/lib/money";

export interface TransferRow extends Transfer {
  isNew?: boolean;
  from: Account | null;
  to: Account | null;
}
export type TransferPatch = Partial<Omit<Transfer, "id">>;

export const NEW_ROW = "new";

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

// Whose fee the server counts it as. Null without a fee.
export const feePayerOf = (row: TransferRow): Account | null => {
  const cost = costOf(row);
  return cost?.what === "fee" && cost.cents ? (row.from ?? row.to) : null;
};

// What didn't arrive.
export function costOf(row: TransferRow): Cost | null {
  if (row.sent === null || row.received === null || isExchange(row)) return null;
  const isLoan = row.to !== null && groupOf(row.to) === "loan";
  return { what: isLoan ? "interest" : "fee", cents: row.sent - row.received };
}
