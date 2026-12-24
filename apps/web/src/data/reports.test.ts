import { create } from "@bufbuild/protobuf";
import * as pb from "@moneymap/contract/home";
import { expect, test } from "vitest";
import type { HouseholdClient } from "./client";
import { fetchRooms } from "./reports";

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
