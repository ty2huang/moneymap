import { create } from "@bufbuild/protobuf";
import type { HouseholdClient } from "@moneymap/client/data/client";
import { Whereabouts } from "@moneymap/client/data/presence";
import { todayISO } from "@moneymap/client/lib/dates";
import { GetNetWorthResponseSchema } from "@moneymap/contract/home";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, expect, test } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "../app/household";
import { NetWorthPage } from "./NetWorthPage";

afterEach(cleanup);

function renderToday(cents: number) {
  const value = create(GetNetWorthResponseSchema, {
    points: [
      { on: todayISO(), totals: { cashCents: BigInt(cents), netWorthCents: BigInt(cents) } },
    ],
  });
  const client = {
    id: "h_1",
    store: createStore(() => ({
      status: "live",
      role: "owner",
      reportsVersion: 0,
      records: { householdSettings: new Map() },
    })),
    ask: async () => ({ case: "netWorth", value }),
    presence: new Whereabouts(() => true),
  } as unknown as HouseholdClient;
  const me = { userId: "u_1", name: "Jordan Lee", role: "owner" as const };
  render(
    <QueryClientProvider client={new QueryClient()}>
      <HouseholdContext value={{ client, me, people: [me] }}>
        <NetWorthPage />
      </HouseholdContext>
    </QueryClientProvider>,
  );
}

test("shows today’s figures before there’s a month to chart", async () => {
  renderToday(1_250_00);
  expect(await screen.findByText("Nothing to chart yet")).toBeDefined();
  expect(screen.getByText("Cash available")).toBeDefined();
  expect(screen.getAllByText("$1,250")).toHaveLength(2);
});

test("shows no figures without any records", async () => {
  renderToday(0);
  expect(await screen.findByText("Nothing to chart yet")).toBeDefined();
  expect(screen.queryByText("Cash available")).toBeNull();
});
