import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Navigate,
  RouterProvider,
} from "@tanstack/react-router";
import { type ReactNode, useMemo, useState } from "react";
import { AccountsPage } from "../accounts/AccountsPage";
import { AssetsPage } from "../assets/AssetsPage";
import { CategoriesPage } from "../categories/CategoriesPage";
import { ContributionLimitsPage } from "../contributions/ContributionLimitsPage";
import { type Access, HouseholdClient, type Refusal } from "../data/client";
import type { Member } from "../data/model";
import { HoldingsPage } from "../holdings/HoldingsPage";
import { InvestmentsPage } from "../investments/InvestmentsPage";
import { OverviewPage } from "../overview/OverviewPage";
import { PreferencesPage } from "../preferences/PreferencesPage";
import { IncomeExpensesPage } from "../reports/IncomeExpensesPage";
import { NetWorthPage } from "../reports/NetWorthPage";
import { TransactionsPage } from "../transactions/TransactionsPage";
import { TransfersPage } from "../transfers/TransfersPage";
import { Brand } from "./Brand";
import { HouseholdContext, useHousehold, useHouseholdState } from "./household";
import { Shell, type UserMenu } from "./Shell";

const APP_VERSION = "0.1.0";

interface RouterContext {
  userMenu: UserMenu;
}
const root = createRootRouteWithContext<RouterContext>()({
  component: function Root() {
    return <Shell userMenu={root.useRouteContext().userMenu} />;
  },
  notFoundComponent: () => <Navigate to="/" replace />,
});
const overview = createRoute({
  getParentRoute: () => root,
  path: "/",
  component: OverviewPage,
});
// The account to show first. The filter can be changed on the page.
const onlyAccount = ({ account }: Record<string, unknown>): { account?: string } =>
  typeof account === "string" ? { account } : {};
const transactions = createRoute({
  getParentRoute: () => root,
  path: "/transactions",
  validateSearch: onlyAccount,
  component: FilteredTransactions,
});
function FilteredTransactions() {
  const { account } = transactions.useSearch();
  return <TransactionsPage key={account ?? ""} accountId={account} />;
}
const accounts = createRoute({
  getParentRoute: () => root,
  path: "/accounts",
  component: AccountsPage,
});
const transfers = createRoute({
  getParentRoute: () => root,
  path: "/transfers",
  component: TransfersPage,
});
const investments = createRoute({
  getParentRoute: () => root,
  path: "/investments",
  validateSearch: ({ account, symbol }: Record<string, unknown>) => ({
    ...onlyAccount({ account }),
    ...(typeof symbol === "string" && { symbol }),
  }),
  component: FilteredInvestments,
});
function FilteredInvestments() {
  const { account, symbol } = investments.useSearch();
  return <InvestmentsPage key={`${account} ${symbol}`} accountId={account} symbol={symbol} />;
}
const holdings = createRoute({
  getParentRoute: () => root,
  path: "/holdings",
  component: HoldingsPage,
});
const assets = createRoute({
  getParentRoute: () => root,
  path: "/assets",
  component: AssetsPage,
});
const contributionLimits = createRoute({
  getParentRoute: () => root,
  path: "/contribution-limits",
  component: ContributionLimitsPage,
});
const incomeExpenses = createRoute({
  getParentRoute: () => root,
  path: "/income-expenses",
  component: IncomeExpensesPage,
});
const netWorth = createRoute({
  getParentRoute: () => root,
  path: "/net-worth",
  component: NetWorthPage,
});
const preferences = createRoute({
  getParentRoute: () => root,
  path: "/preferences",
  component: PreferencesPage,
});
const categories = createRoute({
  getParentRoute: () => root,
  path: "/categories",
  component: CategoriesPage,
});
const router = createRouter({
  routeTree: root.addChildren([
    overview,
    transactions,
    transfers,
    investments,
    accounts,
    holdings,
    assets,
    contributionLimits,
    incomeExpenses,
    netWorth,
    categories,
    preferences,
  ]),
  context: { userMenu: { label: "", entries: [] } },
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

interface Props {
  me: Member;
  people: Member[];
  getAccess: () => Access | Promise<Access>;
  renewEveryMs?: number;
  // Shown while the household can't be, because the user menu isn't there either.
  footer?: ReactNode;
  userMenu: (client: HouseholdClient) => UserMenu;
}

// Give it a key that changes with the person or the household, because it keeps the first getAccess.
export function OpenHousehold({ me, people, getAccess, renewEveryMs, footer, userMenu }: Props) {
  const [client] = useState(
    () =>
      new HouseholdClient({
        getAccess,
        appVersion: APP_VERSION,
        ...(renewEveryMs && { renewEveryMs }),
      }),
  );
  const household = useMemo(() => ({ client, me, people }), [client, me, people]);
  return (
    <HouseholdContext value={household}>
      <Opened footer={footer}>
        <RouterProvider router={router} context={{ userMenu: userMenu(client) }} />
      </Opened>
    </HouseholdContext>
  );
}

function Opened({ footer, children }: { footer: ReactNode; children: ReactNode }) {
  const { client } = useHousehold();
  const isLoaded = useHouseholdState((s) => s.loaded);
  const refusal = useHouseholdState((s) => s.refusal);
  const isLate = useHouseholdState((s) => s.outage === "long");
  if (refusal) {
    return <Refused refusal={refusal} onRetry={() => client.retry()} footer={footer} />;
  }
  return isLoaded ? children : <Finding isLate={isLate} footer={footer} />;
}

export const Outside = ({ footer, children }: { footer?: ReactNode; children: ReactNode }) => (
  <main className="outside">
    <Brand />
    <section className="card notice">{children}</section>
    {footer}
  </main>
);

export function Finding({ isLate, footer }: { isLate: boolean; footer?: ReactNode }) {
  if (!isLate) {
    return (
      <Outside footer={footer}>
        <h2 role="status">Connecting to your home server…</h2>
        <p>This can take a minute if its computer was just paired or turned on.</p>
      </Outside>
    );
  }
  return (
    <Outside footer={footer}>
      <h2 role="status">Your home server is offline</h2>
      <p>Your household’s records are kept on it. This page opens as soon as it’s back.</p>
      <ol>
        <li>Check that its computer is on, awake and connected to your network.</li>
        <li>
          Check that MoneyMap Server is running on it. Restarting the computer starts it again.
        </li>
      </ol>
    </Outside>
  );
}

const REFUSALS: Record<Refusal, [title: string, text: string]> = {
  "no-access": ["You don’t have access", "Ask an owner of the household to add you."],
  "bad-token": ["Your home server didn’t recognize you", "Reload the page to sign in again."],
  "signed-out": ["You’re signed out", "Reload the page to sign in again."],
  "server-too-old": ["Your home server needs an update", "Update MoneyMap Server, then try again."],
  "app-too-old": ["There’s a newer MoneyMap", "Reload the page to get it."],
};

interface RefusedProps {
  refusal: Refusal;
  onRetry: () => void;
  footer: ReactNode;
}

function Refused({ refusal, onRetry, footer }: RefusedProps) {
  const [title, text] = REFUSALS[refusal];
  return (
    <Outside footer={footer}>
      <h2>{title}</h2>
      <p>{text}</p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        Try again
      </button>
    </Outside>
  );
}
