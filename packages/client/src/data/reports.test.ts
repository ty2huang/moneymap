import { create, type MessageInitShape } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { expect, test } from "vitest";
import type { HouseholdClient } from "./client";
import { noRecords } from "./model";
import { fetchNetWorth, fetchRecordHistory, fetchRooms } from "./reports";
import { account, byId } from "./testRecords";

const answering = (answer: Awaited<ReturnType<HouseholdClient["ask"]>>) =>
  ({ ask: async () => answer }) as Partial<HouseholdClient> as HouseholdClient;

test("only what a TFSA withdrawal didn't take off an excess comes back", async () => {
  const value = create(pb.GetContributionRoomResponseSchema, {
    people: [
      {
        plan: pb.Plan.TFSA,
        roomEntryId: "entry",
        withdrawals: [{ amountCents: 370_000n }],
        next: { amountCents: 920_000n, newLimitCents: 750_000n },
      },
    ],
  });
  const { people } = await fetchRooms(answering({ case: "contributionRoom", value }));
  expect(people[0]?.now?.next?.comesBack).toBe(170_000);
});

test("a record's history comes with the accounts that were deleted since", async () => {
  type Entries = MessageInitShape<typeof pb.GetRecordHistoryResponseSchema>["entries"];
  const spentFrom = (accountId: string) => ({
    id: "coffee",
    kind: {
      case: "transaction" as const,
      value: { accountId, type: pb.Flow.EXPENSE, happenedOn: "2026-12-01" },
    },
  });
  const old = {
    id: "old",
    kind: {
      case: "account" as const,
      value: { name: "Old", type: pb.AccountType.CHEQUING, currency: pb.Currency.USD },
    },
  };
  const histories: Record<string, Entries> = {
    coffee: [{ before: spentFrom("old"), after: spentFrom("Chequing") }],
    old: [{ before: old }, { after: old }],
  };
  const asked: string[] = [];
  const client = {
    store: {
      getState: () => ({ records: { ...noRecords(), account: byId([account("Chequing")]) } }),
    },
    ask: async (request: pb.ClientMessage["message"]) => {
      const id = request.case === "getRecordHistory" ? request.value.recordId : "";
      asked.push(id);
      const value = create(pb.GetRecordHistoryResponseSchema, { entries: histories[id] ?? [] });
      return { case: "recordHistory", value };
    },
  } as unknown as HouseholdClient;
  const { entries, deletedAccounts } = await fetchRecordHistory(client, "coffee");
  expect(entries).toHaveLength(1);
  expect(asked).toEqual(["coffee", "old"]);
  expect([...deletedAccounts.values()]).toMatchObject([{ name: "Old", currency: "USD" }]);
});

test("net worth says which points leave out a currency, or that any may on older servers", async () => {
  const leftOutOn = async (first: pb.Currency[]) => {
    const value = create(pb.GetNetWorthResponseSchema, {
      points: [
        { on: "2026-01-31", totals: {}, leftOut: first },
        { on: "2026-02-01", totals: {} },
      ],
      leftOut: [pb.Currency.USD],
    });
    const { points } = await fetchNetWorth(answering({ case: "netWorth", value }));
    return points.map(({ leftOut }) => leftOut);
  };
  expect(await leftOutOn([pb.Currency.USD])).toEqual([["USD"], []]);
  expect(await leftOutOn([])).toEqual([["USD"], ["USD"]]);
});
