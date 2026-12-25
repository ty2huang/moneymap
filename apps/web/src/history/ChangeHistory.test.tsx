import { create, type MessageInitShape } from "@bufbuild/protobuf";
import { timestampFromDate } from "@bufbuild/protobuf/wkt";
import type { HouseholdClient } from "@moneymap/client/data/client";
import { noRecords } from "@moneymap/client/data/model";
import * as pb from "@moneymap/contract/home";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "../app/household";
import { ChangeHistory } from "./ChangeHistory";

afterEach(cleanup);

function open(ask: () => Promise<unknown>, status = "live") {
  const client = {
    id: "one",
    store: createStore(() => ({ status, records: noRecords(), reportsVersion: 0 })),
    ask,
  } as unknown as HouseholdClient;
  const me = { userId: "u_1", name: "Jordan Lee", role: "owner" } as const;
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HouseholdContext value={{ client, me, people: [me] }}>
        <ChangeHistory id="a" name="Savings" onClose={() => {}} />
      </HouseholdContext>
    </QueryClientProvider>,
  );
}
const answerWith = (value: MessageInitShape<typeof pb.GetRecordHistoryResponseSchema>) => () =>
  Promise.resolve({
    case: "recordHistory",
    value: create(pb.GetRecordHistoryResponseSchema, value),
  });
const named = (name: string) => ({
  id: "a",
  kind: { case: "account" as const, value: { name, type: pb.AccountType.SAVINGS } },
});

test("shows who changed what", async () => {
  const at = timestampFromDate(new Date());
  open(
    answerWith({
      entries: [{ userId: "u_1", at, before: named("Rainy day"), after: named("Savings") }],
      hasOlder: true,
    }),
  );
  expect(await screen.findByText("Jordan Lee")).toBeDefined();
  expect(screen.getByRole("definition").textContent).toBe("From Rainy day to Savings");
  expect(screen.getByText("Older changes aren’t shown.")).toBeDefined();
});

test("says so if nobody has changed it", async () => {
  open(answerWith({}));
  expect(await screen.findByText("No changes yet.")).toBeDefined();
});

test("says so if the server is too old to answer", async () => {
  open(() => Promise.reject(new Error("CODE_INVALID")));
  expect(await screen.findByText(/It may need an update/)).toBeDefined();
});

test("waits for a connection", () => {
  open(answerWith({}), "connecting");
  expect(screen.getByText(/once you’re connected/)).toBeDefined();
});
