import {
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  RouterProvider,
} from "@tanstack/react-router";
import { createContext, type ReactNode, use, useMemo, useState } from "react";
import { AccountsPage } from "../accounts/AccountsPage";
import { AssetsPage } from "../assets/AssetsPage";
import { HomeServerPage } from "../backups/HomeServerPage";
import { CategoriesPage } from "../categories/CategoriesPage";
import { ContributionLimitsPage } from "../contributions/ContributionLimitsPage";
import { type GetAccess, HouseholdClient, type Refusal } from "../data/client";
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

// About the household itself, which only exists with a cloud.
export interface HouseholdPage {
  content: ReactNode;
  // Things on it that wait for this person.
  waiting: number;
}

// Not the router's own context, because pages only see changes to that after the next navigation.
const FrameContext = createContext<{
  userMenu: UserMenu;
  householdPage?: HouseholdPage | undefined;
}>({ userMenu: { label: "", entries: [] } });

const root = createRootRoute({
  component: function Root() {
    const { userMenu, householdPage } = use(FrameContext);
    return <Shell userMenu={userMenu} waitingInHousehold={householdPage?.waiting ?? null} />;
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
const household = createRoute({
  getParentRoute: () => root,
  path: "/household",
  component: function Household() {
    return use(FrameContext).householdPage?.content ?? <Navigate to="/" />;
  },
});
const homeServer = createRoute({
  getParentRoute: () => root,
  path: "/home-server",
  component: HomeServerPage,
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
    household,
    preferences,
    homeServer,
  ]),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

// Leaves whatever was open, such as another household's account.
export const showFirstPage = () => router.history.replace("/");

interface Props {
  me: Member;
  people: Member[];
  getAccess: GetAccess;
  renewEveryMs?: number;
  // Shown while the household can't be, because the user menu isn't there either.
  footer?: ReactNode;
  // The page for when the records are on another computer than this browser knows. Not needed in local mode.
  onServerChanged?: (retry: () => void) => ReactNode;
  householdPage?: HouseholdPage;
  userMenu: (client: HouseholdClient) => UserMenu;
}

// Give it a key that changes with the person or the household, because it keeps the first getAccess.
export function OpenHousehold(props: Props) {
  const { me, people, getAccess, renewEveryMs, footer, onServerChanged, householdPage, userMenu } =
    props;
  const [client] = useState(
    () =>
      new HouseholdClient({
        getAccess,
        appVersion: APP_VERSION,
        ...(renewEveryMs && { renewEveryMs }),
      }),
  );
  const opened = useMemo(() => ({ client, me, people }), [client, me, people]);
  return (
    <HouseholdContext value={opened}>
      <Opened footer={footer} onServerChanged={onServerChanged}>
        <FrameContext value={{ userMenu: userMenu(client), householdPage }}>
          <RouterProvider router={router} />
        </FrameContext>
      </Opened>
    </HouseholdContext>
  );
}

interface OpenedProps {
  footer: ReactNode;
  onServerChanged: Props["onServerChanged"];
  children: ReactNode;
}

function Opened({ footer, onServerChanged, children }: OpenedProps) {
  const { client } = useHousehold();
  const isLoaded = useHouseholdState((s) => s.loaded);
  const refusal = useHouseholdState((s) => s.refusal);
  const isLate = useHouseholdState((s) => s.outage === "long");
  const retry = () => client.retry();
  if (refusal === "server-changed" && onServerChanged) return onServerChanged(retry);
  if (refusal) {
    return <Refused refusal={refusal} onRetry={retry} footer={footer} />;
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
  "server-changed": ["Your records are on another computer", "Reload the page to connect to it."],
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
