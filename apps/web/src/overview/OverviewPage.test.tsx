import { create } from "@bufbuild/protobuf";
import type { HouseholdClient } from "@moneymap/client/data/client";
import { Whereabouts } from "@moneymap/client/data/presence";
import {
  AssetType,
  Currency,
  GetBalancesResponseSchema,
  GetIncomeExpensesResponseSchema,
  GetNetWorthResponseSchema,
  ReportCell_Section,
} from "@moneymap/contract/home";
import { QueryClientProvider } from "@tanstack/react-query";
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import { afterAll, afterEach, beforeAll, expect, test, vi } from "vitest";
import { createStore } from "zustand/vanilla";
import { HouseholdContext } from "../app/household";
import { newQueryClient } from "../app/queries";
import { OverviewPage } from "./OverviewPage";

beforeAll(() => void vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 1, 10, 12) }));
afterAll(() => void vi.useRealTimers());
afterEach(cleanup);

const totals = {
  cashCents: 1_000_00n,
  loansCents: 400_00n,
  assets: [
    { type: AssetType.REAL_ESTATE, valueCents: 2_000_00n },
    { type: AssetType.VEHICLE, valueCents: 500_00n },
  ],
  netWorthCents: 3_100_00n,
};
const cells = [
  { month: "2026-02", section: ReportCell_Section.INCOME, amountCents: 900_00n },
  { month: "2026-02", section: ReportCell_Section.EXPENSES, amountCents: 250_00n },
  { month: "2026-01", section: ReportCell_Section.EXPENSES, amountCents: 70_00n },
];
const answers = {
  getBalances: { case: "balances", value: create(GetBalancesResponseSchema, { totals }) },
  getNetWorth: {
    case: "netWorth",
    value: create(GetNetWorthResponseSchema, { points: [{ on: "2026-02-10", totals }] }),
  },
  getIncomeExpenses: {
    case: "incomeExpenses",
    value: create(GetIncomeExpensesResponseSchema, { cells }),
  },
};

const RECORDS = [
  ...["account", "category", "householdSettings", "memberSettings"],
  ...["reimbursement", "trade", "transaction", "transfer"],
];

// The server never answers anything that isn't in here.
function renderOverview(answered: Partial<typeof answers>) {
  const client = {
    id: "h_1",
    store: createStore(() => ({
      status: "live",
      role: "owner",
      reportsVersion: 0,
      records: Object.fromEntries(RECORDS.map((kind) => [kind, new Map()])),
    })),
    ask: ({ case: asked }: { case: keyof typeof answers }) =>
      answered[asked] ? Promise.resolve(answered[asked]) : new Promise(() => {}),
    presence: new Whereabouts(() => true),
  } as unknown as HouseholdClient;
  const me = { userId: "u_1", name: "Jordan Lee", role: "owner" as const };
  const router = createRouter({
    routeTree: createRootRoute({ component: OverviewPage }),
    history: createMemoryHistory(),
  });
  render(
    <QueryClientProvider client={newQueryClient()}>
      <HouseholdContext value={{ client, me, people: [me] }}>
        <RouterProvider router={router} />
      </HouseholdContext>
    </QueryClientProvider>,
  );
}

async function linkTo(label: string, amount = "") {
  const text = await screen.findByText(label, { selector: "a, a *" });
  const link = text.closest("a");
  expect(link?.textContent).toBe(label + amount);
  return link?.getAttribute("href");
}

test("adds up all assets, and links each amount to its page", async () => {
  renderOverview(answers);
  expect(await screen.findByText("$3,100.00")).toBeDefined();
  expect(await linkTo("Cash & deposits", "$1,000.00")).toBe("/accounts");
  expect(await linkTo("Investments", "$0.00")).toBe("/holdings");
  expect(await linkTo("Assets", "$2,500.00")).toBe("/assets");
  expect(await linkTo("Loans & lines of credit", "$400.00")).toBe("/accounts");
  expect(await linkTo("See over time")).toBe("/net-worth");
  expect(await linkTo("Income & expenses")).toBe("/income-expenses");
});

test("counts only this month, whatever else the server is still working out", async () => {
  renderOverview({ getIncomeExpenses: answers.getIncomeExpenses });
  expect(await screen.findByText("+$650.00")).toBeDefined();
  expect(screen.getByText("$900.00")).toBeDefined();
  expect(screen.getByText("$250.00")).toBeDefined();
  expect(await linkTo("Assets", "…")).toBe("/assets");
});

test("shows today's totals without their history", async () => {
  renderOverview({ getBalances: answers.getBalances });
  expect(await screen.findByText("$3,100.00")).toBeDefined();
  expect(await linkTo("Assets", "$2,500.00")).toBe("/assets");
  expect(screen.queryByText(/since/)).toBeNull();
});

test("says only once that a currency is left out", async () => {
  const leftOut = [Currency.USD];
  const month = {
    case: "incomeExpenses",
    value: create(GetIncomeExpensesResponseSchema, { cells, leftOut }),
  };
  const noTotals = { case: "balances", value: create(GetBalancesResponseSchema) };
  const worth = { case: "netWorth", value: create(GetNetWorthResponseSchema, { leftOut }) };
  renderOverview({ getBalances: noTotals, getNetWorth: worth, getIncomeExpenses: month });
  expect(await screen.findByText(/^Amounts in USD are left out/)).toBeDefined();
  expect(await screen.findByText("$900.00")).toBeDefined();
  expect(screen.getAllByRole("status")).toHaveLength(1);
  cleanup();

  // Everything can be converted today, but not on an earlier day.
  renderOverview({ ...answers, getIncomeExpenses: month });
  expect(await screen.findByText(/^Some amounts of this or other months in USD/)).toBeDefined();
  expect(screen.getAllByRole("status")).toHaveLength(1);
});
