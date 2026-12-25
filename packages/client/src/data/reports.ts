import { create } from "@bufbuild/protobuf";
import { timestampMs } from "@bufbuild/protobuf/wkt";
import * as pb from "@moneymap/contract/home";
import type { Currency } from "../lib/money";
import type { HouseholdClient } from "./client";
import { readAssetType, readCurrency, readOptional, readPlan, readRecord } from "./codec";
import type { Account, AssetType, Plan, SavedRecord } from "./model";

// Amounts are cents in the household's currency, unless they say otherwise.

export interface Totals {
  cash: number;
  investments: number;
  creditCards: number;
  loans: number;
  assets: { type: AssetType; value: number }[];
  netWorth: number;
}

export interface Balance {
  // In the account's currency. On cards and loans, what's owed.
  amount: number;
  // Null without an exchange rate.
  home: number | null;
  // What share prices have added since the account was added, in the account's currency.
  growth: number;
}

export interface Balances {
  accounts: ReadonlyMap<string, Balance>;
  // Null without an exchange rate for every account.
  totals: Totals | null;
}

const readTotals = (t: pb.Totals): Totals => ({
  cash: Number(t.cashCents),
  investments: Number(t.investmentsCents),
  creditCards: Number(t.creditCardsCents),
  loans: Number(t.loansCents),
  assets: t.assets.map((a) => ({ type: readAssetType(a.type), value: Number(a.valueCents) })),
  netWorth: Number(t.netWorthCents),
});

type Message = pb.ServerMessage["message"];
type Answer = Exclude<Message, { case: undefined }>;
type ValueOf<C extends Answer["case"]> = Extract<Answer, { case: C }>["value"];

export async function answerTo<C extends Answer["case"]>(
  client: HouseholdClient,
  request: pb.ClientMessage["message"],
  expected: C,
): Promise<ValueOf<C>> {
  const answer = await client.ask(request);
  if (answer.case !== expected) throw new Error(`The server couldn't answer ${request.case}`);
  return answer.value as ValueOf<C>;
}

export async function fetchBalances(client: HouseholdClient): Promise<Balances> {
  const value = create(pb.GetBalancesRequestSchema);
  const answer = await answerTo(client, { case: "getBalances", value }, "balances");
  const accounts = answer.accounts.map((a): [string, Balance] => [
    a.accountId,
    {
      amount: Number(a.balanceCents),
      home: readOptional(a.balanceHomeCents),
      growth: Number(a.growthCents),
    },
  ]);
  return { accounts: new Map(accounts), totals: answer.totals ? readTotals(answer.totals) : null };
}

export interface NetWorth {
  // The end of each month, then today.
  points: { date: string; totals: Totals }[];
  // Accounts in these currencies are missing, because there's no exchange rate.
  leftOut: Currency[];
}

export async function fetchNetWorth(client: HouseholdClient): Promise<NetWorth> {
  const value = create(pb.GetNetWorthRequestSchema);
  const { points, leftOut } = await answerTo(client, { case: "getNetWorth", value }, "netWorth");
  return {
    points: points.flatMap(({ on, totals }) =>
      totals ? [{ date: on, totals: readTotals(totals) }] : [],
    ),
    leftOut: leftOut.map(readCurrency),
  };
}

export type ReportMode = "net" | "cashflow";
export type Section =
  | "income"
  | "expenses"
  | "loanInterest"
  | "transferFees"
  | "tradingFees"
  | "loanPayments"
  | "stockTrades";

export interface ReportCell {
  // "2026-12"
  month: string;
  section: Section;
  // The subcategory or category, of income and expenses. Null is uncategorized.
  categoryId: string | null;
  // The account, in the other sections. Null isn't in MoneyMap.
  accountId: string | null;
  // Positive adds to its section.
  amount: number;
}

export interface IncomeExpenses {
  mode: ReportMode;
  cells: ReportCell[];
  leftOut: Currency[];
}

const SECTIONS: Partial<Record<pb.ReportCell_Section, Section>> = {
  [pb.ReportCell_Section.INCOME]: "income",
  [pb.ReportCell_Section.EXPENSES]: "expenses",
  [pb.ReportCell_Section.LOAN_INTEREST]: "loanInterest",
  [pb.ReportCell_Section.TRANSFER_FEES]: "transferFees",
  [pb.ReportCell_Section.TRADING_FEES]: "tradingFees",
  [pb.ReportCell_Section.LOAN_PAYMENTS]: "loanPayments",
  [pb.ReportCell_Section.STOCK_TRADES]: "stockTrades",
};

export async function fetchIncomeExpenses(
  client: HouseholdClient,
  mode: ReportMode,
): Promise<IncomeExpenses> {
  const { NET, CASHFLOW } = pb.IncomeExpensesMode;
  const value = create(pb.GetIncomeExpensesRequestSchema, {
    mode: mode === "net" ? NET : CASHFLOW,
  });
  const request = { case: "getIncomeExpenses", value } as const;
  const { cells, leftOut } = await answerTo(client, request, "incomeExpenses");
  return {
    mode,
    cells: cells.flatMap(({ month, section, categoryId, accountId, amountCents }) => {
      const known = SECTIONS[section];
      if (!known) return [];
      return {
        month,
        section: known,
        categoryId: categoryId ?? null,
        accountId: accountId ?? null,
        amount: Number(amountCents),
      };
    }),
    leftOut: leftOut.map(readCurrency),
  };
}

export interface Holding {
  accountId: string;
  symbol: string;
  exchange: string;
  // Empty if it's not known.
  name: string;
  // Hundred-millionths. Negative when sold short.
  shares: number;
  // For one share, in hundred-millionths of the account's currency. Null if a trade has no price.
  averagePrice: number | null;
  price: number | null;
  // Where the price is from. The market's own price on that day, quoted, is another one if there was a split since then.
  priceFrom:
    | { what: "market"; date: string; quoted: number }
    | { what: "trade" | "typed"; date: string }
    | null;
  // Cents in the account's currency.
  value: number | null;
  gain: number | null;
  valueHome: number | null;
  gainHome: number | null;
  // More were sold than bought in an account that can't sell short.
  isMissingTrades: boolean;
}

function readPriceFrom({
  marketPriceOn,
  marketPriceE8,
  pricedOn,
  priceFromTradeOn,
}: pb.Holding): Holding["priceFrom"] {
  if (marketPriceOn) {
    return { what: "market", date: marketPriceOn, quoted: Number(marketPriceE8) };
  }
  if (pricedOn) return { what: "typed", date: pricedOn };
  return priceFromTradeOn ? { what: "trade", date: priceFromTradeOn } : null;
}

export async function fetchHoldings(client: HouseholdClient): Promise<Holding[]> {
  const value = create(pb.GetHoldingsRequestSchema);
  const { holdings } = await answerTo(client, { case: "getHoldings", value }, "holdings");
  return holdings.map((h) => ({
    accountId: h.accountId,
    symbol: h.symbol,
    exchange: h.exchange,
    name: h.name,
    shares: Number(h.sharesE8),
    averagePrice: readOptional(h.averagePriceE8),
    price: readOptional(h.priceE8),
    priceFrom: readPriceFrom(h),
    value: readOptional(h.valueCents),
    gain: readOptional(h.gainCents),
    valueHome: readOptional(h.valueHomeCents),
    gainHome: readOptional(h.gainHomeCents),
    isMissingTrades: h.missingTrades,
  }));
}

export interface RoomFlow {
  transferId: string;
  date: string;
  amount: number;
}

// In CAD, whatever the household's currency is.
export interface Room {
  plan: Plan;
  userId: string;
  // Null until someone enters it.
  now: {
    entryId: string;
    // Where this year's count starts, and the room then.
    from: string;
    start: number;
    contributions: RoomFlow[];
    withdrawals: RoomFlow[];
    // Below zero when over.
    left: number;
    // How far over is allowed before it's taxed.
    buffer: number;
    lifetimeLeft: number | null;
    next: {
      on: string;
      amount: number;
      newLimit: number;
      // Of what was withdrawn this year. TFSA only.
      comesBack: number;
      carriedOver: number;
      isCapped: boolean;
      isEstimated: boolean;
    } | null;
    // The tax year whose notice of assessment should have come by now.
    dueFromYear: number | null;
  } | null;
}

export interface Rooms {
  people: Room[];
  // This year's, if it's known. Servers up to 0.2.0 never send it.
  tfsaLimit: { year: number; amount: number } | null;
  leftOut: Currency[];
}

const readRoomFlow = ({ transferId, on, amountCents }: pb.RoomFlow): RoomFlow => ({
  transferId,
  date: on,
  amount: Number(amountCents),
});

export async function fetchRooms(client: HouseholdClient): Promise<Rooms> {
  const value = create(pb.GetContributionRoomRequestSchema);
  const request = { case: "getContributionRoom", value } as const;
  const { people, leftOut, tfsaLimit } = await answerTo(client, request, "contributionRoom");
  return {
    people: people.map(
      (p): Room => ({
        plan: readPlan(p.plan),
        userId: p.userId,
        now:
          p.roomEntryId === undefined
            ? null
            : {
                entryId: p.roomEntryId,
                from: p.from,
                start: Number(p.startCents),
                contributions: p.contributions.map(readRoomFlow),
                withdrawals: p.withdrawals.map(readRoomFlow),
                left: Number(p.leftCents),
                buffer: Number(p.bufferCents),
                lifetimeLeft: readOptional(p.lifetimeLeftCents),
                next: p.next
                  ? {
                      on: p.next.on,
                      amount: Number(p.next.amountCents),
                      newLimit: Number(p.next.newLimitCents),
                      comesBack:
                        p.plan === pb.Plan.TFSA
                          ? Number(p.next.amountCents - p.leftCents - p.next.newLimitCents)
                          : 0,
                      carriedOver: Number(p.next.carriedOverCents),
                      isCapped: p.next.cappedByLifetime,
                      isEstimated: p.next.isLimitEstimated,
                    }
                  : null,
                dueFromYear: p.dueFromYear ?? null,
              },
      }),
    ),
    tfsaLimit: tfsaLimit ? { year: tfsaLimit.year, amount: Number(tfsaLimit.amountCents) } : null,
    leftOut: leftOut.map(readCurrency),
  };
}

export interface ActivityItem {
  userId: string;
  at: Date;
  action: string;
  recordType: string;
  count: number;
  // What it was called then. Empty for records without a name.
  name: string;
  // The old name if it was renamed, or the new setting.
  detail: string;
}

export async function fetchActivity(
  client: HouseholdClient,
  limit: number,
): Promise<ActivityItem[]> {
  const value = create(pb.ListActivityRequestSchema, { limit });
  const { items } = await answerTo(client, { case: "listActivity", value }, "activity");
  return items.map(({ userId, at, action, recordType, count, name, detail }) => ({
    userId,
    at: new Date(at ? timestampMs(at) : 0),
    action,
    recordType,
    count,
    name,
    detail,
  }));
}

export interface HistoryEntry {
  userId: string;
  at: Date;
  // Null when it was created.
  before: SavedRecord | null;
  // Null when it was deleted.
  after: SavedRecord | null;
}

export interface RecordHistory {
  // The newest first. Those of an asset include its values, and those of a transaction its
  // reimbursements.
  entries: HistoryEntry[];
  // There are more than the server sends.
  hasOlder: boolean;
  // The accounts in it that the household no longer has, as they last were.
  deletedAccounts: ReadonlyMap<string, Account>;
}

const accountsIn = (saved: SavedRecord | null): (string | null)[] => {
  switch (saved?.kind) {
    case "transaction":
    case "trade":
      return [saved.record.accountId];
    case "transfer":
      return [saved.record.fromId, saved.record.toId];
    case "asset":
      return [saved.record.loanId];
    default:
      return [];
  }
};

export async function fetchRecordHistory(
  client: HouseholdClient,
  recordId: string,
): Promise<RecordHistory> {
  const history = await askForHistory(client, recordId);
  const known = client.store.getState().records.account;
  const ids = history.entries.flatMap(({ before, after }) => [before, after].flatMap(accountsIn));
  const deletedAccounts = new Map<string, Account>();
  await Promise.all(
    [...new Set(ids)].map(async (id) => {
      if (!id || known.has(id)) return;
      const [last] = (await askForHistory(client, id)).entries;
      if (last?.before?.kind === "account") deletedAccounts.set(id, last.before.record);
    }),
  );
  return { ...history, deletedAccounts };
}

async function askForHistory(client: HouseholdClient, recordId: string) {
  const value = create(pb.GetRecordHistoryRequestSchema, { recordId });
  const request = { case: "getRecordHistory", value } as const;
  const { entries, hasOlder } = await answerTo(client, request, "recordHistory");
  return {
    entries: entries.map(({ userId, at, before, after }) => ({
      userId,
      at: new Date(at ? timestampMs(at) : 0),
      before: before ? readRecord(before) : null,
      after: after ? readRecord(after) : null,
    })),
    hasOlder,
  };
}
