import { account, byId } from "@moneymap/client/data/testRecords";
import { blankTrade } from "@moneymap/client/investments/form";
import { blankTransaction } from "@moneymap/client/transactions/rows";
import { blankTransfer } from "@moneymap/client/transfers/form";
import { expect, test } from "vitest";
import { activityIn } from "./activity";

const accounts = byId([account("chequing"), account("tfsa", { type: "tfsa" })]);
const transfer = {
  ...blankTransfer(accounts, "2026-06-01", "chequing", "tfsa"),
  id: "1",
  receivedOn: "2026-06-03",
};
const rows = {
  transactions: [{ ...blankTransaction("2026-06-02", "chequing", "CAD"), id: "2" }],
  transfers: [transfer],
  trades: [{ ...blankTrade(accounts, "2026-06-04", "tfsa"), id: "3" }],
};
const listed = (accountId: string) => activityIn(accountId, rows).map(({ is, date }) => [is, date]);

test("a transfer is in both accounts, on the day it left one and arrived in the other", () => {
  expect(listed("chequing")).toEqual([
    ["transaction", "2026-06-02"],
    ["transfer", "2026-06-01"],
  ]);
  expect(listed("tfsa")).toEqual([
    ["trade", "2026-06-04"],
    ["transfer", "2026-06-03"],
  ]);
});
