import type { HouseholdState } from "@moneymap/client/data/client";
import { noRecords, type Records, type Trade, type Transfer } from "@moneymap/client/data/model";
import { account, byId } from "@moneymap/client/data/testRecords";
import { REPORT_FILTERS } from "@moneymap/client/transfers/rows";
import { expect, test } from "vitest";
import { tradeBook } from "../investments/book";
import { tradesShown, tradesStillThere, wholeTradeView } from "../investments/view";
import { transferBook } from "../transfers/book";
import { onlyAccountIn, transfersShown, transfersStillThere } from "../transfers/view";
import { ALL } from "./period";
import { partText, type ReportPart, wholeListView } from "./view";

const transfer = (id: string, patch: Partial<Transfer>): Transfer => ({
  id,
  date: "2026-12-01",
  receivedOn: "2026-12-01",
  fromId: "chequing",
  toId: "savings",
  sent: 10000,
  received: null,
  description: "",
  ...patch,
});
const trade = (id: string, patch: Partial<Trade>): Trade => ({
  id,
  date: "2026-12-01",
  accountId: "tfsa",
  side: "buy",
  symbol: "MADEUP",
  exchange: "",
  shares: 100000000,
  price: 100000000,
  fee: 0,
  description: "",
  ...patch,
});
const accounts = [
  account("chequing"),
  account("savings"),
  account("loan", { type: "mortgage" }),
  account("tfsa", { type: "tfsa" }),
  account("rrsp", { type: "rrsp" }),
];
const records: Records = {
  ...noRecords(),
  account: byId(accounts),
  transfer: byId([
    transfer("free", {}),
    transfer("with-fee", { received: 9800 }),
    transfer("with-their-fee", { fromId: "savings", toId: "chequing", received: 9800 }),
    transfer("payment", { toId: "loan", received: 4000 }),
    transfer("payment-without-interest", { toId: "loan", received: 10000 }),
    transfer("borrowed", { fromId: "loan", toId: "chequing" }),
    transfer("unfinished", { toId: "loan", sent: null }),
  ]),
  trade: byId([
    trade("free", {}),
    trade("with-fee", { fee: 999 }),
    trade("elsewhere", { accountId: "rrsp", fee: 999 }),
    trade("unfinished", { price: null, fee: 999 }),
  ]),
};
const state = { records } as HouseholdState;

test("an amount in a report opens only the transfers that count in it", () => {
  const shown = (filter: string, accountIds: string[]) =>
    transfersShown(
      transferBook()(state),
      { ...wholeListView, period: ALL, part: { filter, accountIds } },
      null,
    )
      .map(({ id }) => id)
      .sort();
  expect(shown("feePayer", ["chequing"])).toEqual(["with-fee"]);
  expect(shown("feePayer", ["chequing", "savings"])).toEqual(["with-fee", "with-their-fee"]);
  expect(shown("interest", ["loan"])).toEqual(["payment"]);
  expect(shown("loan", ["loan"])).toEqual(["borrowed", "payment", "payment-without-interest"]);
});

test("an amount in a report opens only the trades that count in it", () => {
  const shown = (filter: string, accountIds: string[]) =>
    tradesShown(
      tradeBook()(state, new Map()),
      { ...wholeTradeView, period: ALL, part: { filter, accountIds } },
      null,
    )
      .map(({ id }) => id)
      .sort();
  expect(shown("feePayer", ["tfsa"])).toEqual(["with-fee"]);
  expect(shown("feePayer", ["tfsa", "rrsp"])).toEqual(["elsewhere", "with-fee"]);
  expect(shown("tradedIn", ["tfsa"])).toEqual(["free", "with-fee"]);
});

test("knows whose money came in or went out", () => {
  const only = (part: ReportPart | null, accountId: string | null = null) =>
    onlyAccountIn({ ...wholeListView, accountId, part });
  expect(only(null)).toBeNull();
  expect(only(null, "chequing")).toBe("chequing");
  expect(only({ filter: "loan", accountIds: ["loan"] })).toBe("loan");
  expect(only({ filter: "loan", accountIds: ["loan", "other-loan"] })).toBeNull();
  expect(only({ filter: "feePayer", accountIds: ["chequing"] })).toBeNull();
});

test("says what it shows, until its accounts are gone", () => {
  const part = { filter: "feePayer", accountIds: ["chequing", "savings"] };
  expect(partText(part, REPORT_FILTERS, accounts)).toBe("Fee paid from 2 accounts");
  const [chequing] = accounts;
  if (!chequing) throw new Error("There should be an account");
  expect(partText(part, REPORT_FILTERS, [chequing])).toBe(`Fee paid from ${chequing.name}`);
  const gone = { ...part, accountIds: ["gone"] };
  expect(
    transfersStillThere({ ...wholeListView, part: gone }, transferBook()(state), null).part,
  ).toBeNull();
  expect(
    tradesStillThere({ ...wholeTradeView, part: gone }, tradeBook()(state, new Map()), null).part,
  ).toBeNull();
});
