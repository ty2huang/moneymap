import { create, type MessageInitShape } from "@bufbuild/protobuf";
import type { HouseholdClient } from "@moneymap/client/data/client";
import { Whereabouts } from "@moneymap/client/data/presence";
import { todayISO } from "@moneymap/client/lib/dates";
import { Currency, GetNetWorthResponseSchema } from "@moneymap/contract/home";
import { QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "../app/household";
import { newQueryClient } from "../app/queries";
import { NetWorthPage } from "./NetWorthPage";

// What jsdom doesn't have.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);
afterEach(cleanup);

type Points = MessageInitShape<typeof GetNetWorthResponseSchema>["points"];

function renderPage(points: Points) {
  let value = create(GetNetWorthResponseSchema, { points });
  const store = createStore(() => ({
    status: "live",
    role: "owner",
    reportsVersion: 0,
    records: { householdSettings: new Map() },
  }));
  const client = {
    id: "h_1",
    store,
    ask: async () => ({ case: "netWorth", value }),
    presence: new Whereabouts(() => true),
  } as unknown as HouseholdClient;
  const me = { userId: "u_1", name: "Jordan Lee", role: "owner" as const };
  render(
    <QueryClientProvider client={newQueryClient()}>
      <HouseholdContext value={{ client, me, people: [me] }}>
        <NetWorthPage />
      </HouseholdContext>
    </QueryClientProvider>,
  );
  return (next: Points) => {
    value = create(GetNetWorthResponseSchema, { points: next });
    act(() => store.setState(({ reportsVersion }) => ({ reportsVersion: reportsVersion + 1 })));
  };
}

const pointOf = (on: string, cents: number) => ({
  on,
  totals: { cashCents: BigInt(cents), netWorthCents: BigInt(cents) },
});

test.each([
  [1_250_00, "$1,250.00"],
  [0, "$0.00"],
])(
  "shows today’s figures on the first day, with nothing to chart: %i cents",
  async (cents, worth) => {
    renderPage([pointOf(todayISO(), cents)]);
    expect(await screen.findByText("Nothing to chart yet")).toBeDefined();
    expect(
      screen.getByText("Net worth", { selector: ".stat *" }).closest(".stat")?.textContent,
    ).toContain(worth);
  },
);

test("says what’s left out of today’s figures, whichever months were chosen before", async () => {
  const change = renderPage([
    pointOf("2026-01-31", 900_00),
    { ...pointOf(todayISO(), 1_250_00), leftOut: [Currency.USD] },
  ]);
  expect(await screen.findByText(/Accounts in USD are left out/)).toBeDefined();
  fireEvent.change(screen.getByLabelText("Last month"), { target: { value: "0" } });
  expect(screen.queryByText(/Accounts in USD are left out/)).toBeNull();

  change([{ ...pointOf(todayISO(), 1_250_00), leftOut: [Currency.USD] }]);
  expect(await screen.findByText("Nothing to chart yet")).toBeDefined();
  expect(screen.getByText(/Accounts in USD are left out/)).toBeDefined();
});
