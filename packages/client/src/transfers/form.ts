import type { Account, Records } from "../data/model";
import { type Currency, centsText, money, parseMoney } from "../lib/money";
import { numberError } from "../lib/typedNumber";
import {
  accountOf,
  costOf,
  ELSEWHERE,
  isExchange,
  NEW_ROW,
  sentIn,
  type TransferPatch,
  type TransferRow,
} from "./rows";

// What's typed in the form.
export interface TransferFields
  extends Pick<TransferRow, "date" | "receivedOn" | "fromId" | "toId" | "description"> {
  sent: string;
  received: string;
}

export interface TransferProblem {
  field: "sent" | "received" | "date" | "to" | "receivedOn";
  message: string;
}

export const blankTransfer = (
  account: Records["account"],
  date: string,
  fromId: string | null,
  toId: string | null = null,
): TransferRow => ({
  id: NEW_ROW,
  isNew: true,
  date,
  receivedOn: date,
  fromId,
  toId,
  sent: null,
  received: null,
  description: "",
  from: accountOf(account, fromId),
  to: accountOf(account, toId),
});

export const titleOf = ({ to }: Pick<TransferRow, "to">) => `To ${to?.name ?? ELSEWHERE}`;

export const fieldsOf = (row: TransferRow): TransferFields => ({
  date: row.date,
  receivedOn: row.receivedOn,
  fromId: row.fromId,
  toId: row.toId,
  description: row.description,
  sent: row.sent === null ? "" : centsText(row.sent),
  received: row.received === null ? "" : centsText(row.received),
});

// It arrives the same day until someone says otherwise.
export const withDate = (fields: TransferFields, date: string): Partial<TransferFields> => ({
  date,
  ...(fields.receivedOn === fields.date && { receivedOn: date }),
});

export interface Receiving {
  sides: Pick<TransferRow, "from" | "to">;
  label: string;
  hint: string;
}

// What the form says about the amount that arrives.
export function receivingOf(
  { fromId, toId, ...typed }: TransferFields,
  row: TransferRow,
  accounts: readonly Account[],
  home: Currency,
): Receiving {
  const find = (id: string | null) => accounts.find((a) => a.id === id) ?? null;
  const sides = { from: find(fromId), to: find(toId) };
  const now = {
    ...row,
    ...sides,
    sent: parseMoney(typed.sent)?.cents ?? null,
    received: parseMoney(typed.received)?.cents ?? null,
  };
  const cost = costOf(now);
  const isToLoan = costOf({ ...now, sent: 0, received: 0 })?.what === "interest";
  const hint = isExchange(sides)
    ? "Leave this empty to estimate it from the exchange rate."
    : cost && cost.cents > 0
      ? `The other ${money(cost.cents, sentIn(sides, home))} is ${cost.what === "fee" ? "a fee" : "interest"}.`
      : isToLoan
        ? "The part that lowers what you owe. The rest is interest."
        : "Leave this empty if all of it arrived.";
  return { sides, label: isToLoan ? "Principal paid" : "Amount received", hint };
}

export function readTransfer(
  fields: TransferFields,
): { patch: TransferPatch } | { problem: TransferProblem } {
  const fail = (field: TransferProblem["field"], message: string) => ({
    problem: { field, message },
  });
  const sent = parseMoney(fields.sent)?.cents;
  const received = fields.received.trim() ? parseMoney(fields.received)?.cents : null;
  if (!sent) return fail("sent", numberError(fields.sent, "Enter an amount."));
  if (received === undefined) {
    return fail("received", numberError(fields.received, "Enter an amount, or leave it empty."));
  }
  if (!fields.date) return fail("date", "Choose a date.");
  if (!fields.receivedOn || fields.receivedOn < fields.date) {
    return fail("receivedOn", "Choose the day it was sent, or a later one.");
  }
  return {
    patch: {
      ...fields,
      description: fields.description.trim(),
      sent: Math.abs(sent),
      received: received === null ? null : Math.abs(received),
    },
  };
}

// Where to show what planEdit has against it.
export const problemOf = (message: string): TransferProblem => ({
  field: /arrive/.test(message) ? "received" : "to",
  message,
});
