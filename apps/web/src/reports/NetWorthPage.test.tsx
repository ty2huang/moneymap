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

function renderToday(cents: number, records: { account?: number; asset?: number }) {
  const some = (count = 0) => new Map(Array.from({ length: count }, (_, i) => [`${i}`, {}]));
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
      records: {
        householdSettings: new Map(),
        account: some(records.account),
        asset: some(records.asset),
      },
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

test.each([
  ["an account", 1_250_00, { account: 1 }, "$1,250"],
  ["an empty account", 0, { account: 1 }, "$0"],
  ["only an asset", 1_250_00, { asset: 1 }, "$1,250"],
])(
  "shows today’s figures before there’s a month to chart, with %s",
  async (_, cents, records, worth) => {
    renderToday(cents, records);
    expect(await screen.findByText("Nothing to chart yet")).toBeDefined();
    expect(
      screen.getByText("Net worth", { selector: ".stat *" }).closest(".stat")?.textContent,
    ).toContain(worth);
  },
);

test("shows no figures without any records", async () => {
  renderToday(0, {});
  expect(await screen.findByText("Nothing to chart yet")).toBeDefined();
  expect(screen.queryByText("Cash available")).toBeNull();
});
