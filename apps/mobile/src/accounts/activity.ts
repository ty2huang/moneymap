import type { TradeRow } from "@moneymap/client/investments/rows";
import type { TransactionRow } from "@moneymap/client/transactions/rows";
import type { TransferRow } from "@moneymap/client/transfers/rows";
import { latestFirst } from "../lists/days";

export type AccountItem = { id: string; date: string } & (
  | { is: "transaction"; row: TransactionRow }
  | { is: "transfer"; row: TransferRow }
  | { is: "trade"; row: TradeRow }
);

interface Rows {
  transactions: readonly TransactionRow[];
  transfers: readonly TransferRow[];
  trades: readonly TradeRow[];
}

// Everything that changed the account's balance, on the day it did, the latest first.
export const activityIn = (
  accountId: string,
  { transactions, transfers, trades }: Rows,
): AccountItem[] =>
  [
    ...transactions
      .filter((row) => row.accountId === accountId)
      .map((row): AccountItem => ({ is: "transaction", id: row.id, date: row.date, row })),
    ...transfers
      .filter((row) => row.fromId === accountId || row.toId === accountId)
      .map((row): AccountItem => {
        const date = row.toId === accountId ? row.receivedOn : row.date;
        return { is: "transfer", id: row.id, date, row };
      }),
    ...trades
      .filter((row) => row.accountId === accountId)
      .map((row): AccountItem => ({ is: "trade", id: row.id, date: row.date, row })),
  ].sort(latestFirst);
