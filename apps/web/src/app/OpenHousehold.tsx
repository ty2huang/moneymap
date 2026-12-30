import { type GetAccess, HouseholdClient, type Refusal } from "@moneymap/client/data/client";
import type { Member } from "@moneymap/client/data/model";
import { ago } from "@moneymap/client/lib/dates";
import type { Filters } from "@moneymap/client/lib/filters";
import {
  createRootRoute,
  createRoute,
  createRouter,
  Navigate,
  RouterProvider,
  useLocation,
} from "@tanstack/react-router";
import { type ComponentType, createContext, type ReactNode, use, useMemo, useState } from "react";
import { useStore } from "zustand";
import version from "../../VERSION?raw";
import { AccountsPage } from "../accounts/AccountsPage";
import { AssetsPage } from "../assets/AssetsPage";
import { HomeServerPage } from "../backups/HomeServerPage";
import { CategoriesPage } from "../categories/CategoriesPage";
import { ContributionLimitsPage } from "../contributions/ContributionLimitsPage";
import { HoldingsPage } from "../holdings/HoldingsPage";
import { InvestmentsPage } from "../investments/InvestmentsPage";
import { OverviewPage } from "../overview/OverviewPage";
import { PreferencesPage } from "../preferences/PreferencesPage";
import { IncomeExpensesPage } from "../reports/IncomeExpensesPage";
import { NetWorthPage } from "../reports/NetWorthPage";
import { TransactionsPage } from "../transactions/TransactionsPage";
import { TransfersPage } from "../transfers/TransfersPage";
import { Icon } from "../ui/Icon";
import { APP_ROOT } from "./address";
import { Brand } from "./Brand";
import { browser } from "./browser";
import { HouseholdContext, useHousehold, useHouseholdState } from "./household";
import { pageAt } from "./pages";
import { Shell, type Switcher, type UserMenu } from "./Shell";

// About the household itself, which only exists with a cloud.
export interface HouseholdPage {
  content: ReactNode;
  // Things on it that wait for this person.
  waiting: number;
}

// The computer that keeps the household's records.
export interface ServerPlace {
  label: string;
  // Whether the cloud can reach it, even if this browser can't.
  isOnline: boolean;
  // Whether it has to be updated before this app can open the household.
  isTooOld: boolean;
  lastSeen?: Date;
}

// Not the router's own context, because pages only see changes to that after the next navigation.
const FrameContext = createContext<{
  userMenu: UserMenu;
  switcher?: Switcher | undefined;
  householdPage?: HouseholdPage | undefined;
  devicesPage?: ReactNode;
  serverUpdate?: ReactNode;
}>({ userMenu: { detail: "", label: "", header: "", entries: [] } });

// A sheet, with the filters that another page opened it with.
function Filtered({ page: Page }: { page: ComponentType<{ filters: Filters | undefined }> }) {
  const filters = useLocation({ select: ({ state }) => state.filters });
  return <Page key={JSON.stringify(filters)} filters={filters} />;
}

const root = createRootRoute({
  component: function Root() {
    const { userMenu, switcher, householdPage, serverUpdate } = use(FrameContext);
    return (
      <Shell
        userMenu={userMenu}
        switcher={switcher}
        waitingInHousehold={householdPage?.waiting ?? null}
        insteadOfRecords={serverUpdate}
      />
    );
  },
  notFoundComponent: () => <Navigate to="/" replace />,
});
const overview = createRoute({
  getParentRoute: () => root,
  path: "/",
  component: OverviewPage,
});
const transactions = createRoute({
  getParentRoute: () => root,
  path: "/transactions",
  component: () => <Filtered page={TransactionsPage} />,
});
const accounts = createRoute({
  getParentRoute: () => root,
  path: "/accounts",
  component: AccountsPage,
});
const transfers = createRoute({
  getParentRoute: () => root,
  path: "/transfers",
  component: () => <Filtered page={TransfersPage} />,
});
const investments = createRoute({
  getParentRoute: () => root,
  path: "/investments",
  component: () => <Filtered page={InvestmentsPage} />,
});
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
const devices = createRoute({
  getParentRoute: () => root,
  path: "/devices",
  component: function Devices() {
    return use(FrameContext).devicesPage ?? <Navigate to="/" />;
  },
});
const homeServer = createRoute({
  getParentRoute: () => root,
  path: "/home-server",
  component: function HomeServer() {
    return use(FrameContext).householdPage ? (
      <Navigate to="/household" replace />
    ) : (
      <HomeServerPage />
    );
  },
});
const router = createRouter({
  basepath: APP_ROOT,
  // It scrolls on the pages with a report table. The router always does the window.
  scrollToTopSelectors: [".main-wrap"],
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
    devices,
    homeServer,
  ]),
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
  // Not in the address, because the web host logs those and these name accounts and symbols.
  interface HistoryState {
    filters?: Filters;
  }
}

// Leaves whatever was open, such as another household's account.
export const showFirstPage = () => router.history.replace(APP_ROOT);

interface Props {
  me: Member;
  people: Member[];
  // Missing in local mode, along with the name, the switcher and the server.
  id?: string;
  name?: string;
  switcher?: Switcher;
  server?: ServerPlace | undefined;
  getAccess: GetAccess;
  onRefusal?: (refusal: Refusal) => void;
  renewEveryMs?: number;
  // Shown while the household can't be, because the user menu isn't there either.
  footer?: ReactNode;
  // The page for when the records are on another computer than this browser knows. Not needed in local mode.
  onServerChanged?: (retry: () => void) => ReactNode;
  householdPage?: HouseholdPage;
  // About the person's own devices, which also only exist with a cloud.
  devicesPage?: ReactNode;
  // What to show in place of the records if they can't be opened, if the cloud says that it's for an update.
  serverUpdate?: ReactNode;
  userMenu: (client: HouseholdClient) => UserMenu;
}

// Give it a key that changes with the person or the household, because it keeps the first getAccess.
export function OpenHousehold(props: Props) {
  const { me, people, id, name, getAccess, onRefusal, renewEveryMs } = props;
  const { footer, onServerChanged } = props;
  const { switcher, server, householdPage, devicesPage, serverUpdate, userMenu } = props;
  const connect = () =>
    new HouseholdClient({
      device: browser,
      getAccess,
      appVersion: version.trim(),
      page: {
        read: () => pageAt(router.history.location.pathname),
        subscribe: (onChange) => router.history.subscribe(onChange),
      },
      ...(onRefusal && { onRefusal }),
      ...(renewEveryMs && { renewEveryMs }),
    });
  const [client, setClient] = useState(connect);
  const isLoaded = useStore(client.store, (s) => s.loaded);
  const isRefused = useStore(client.store, (s) => s.refusal === "server-too-old");
  const isTooOld = server?.isTooOld ?? false;
  const [wasTooOld, setWasTooOld] = useState(isTooOld);
  if (isTooOld !== wasTooOld) {
    setWasTooOld(isTooOld);
    // A client that was refused doesn't try again by itself, and one that's connecting can still be refused for what it
    // asked before.
    if (!isTooOld && !isLoaded) setClient(connect);
  }
  // Records that are open stay open, so that nothing half typed is lost.
  const update = !isLoaded || isRefused ? serverUpdate : null;
  const opened = useMemo(
    () => ({ client, me, people, ...(id && { id }), ...(name && { name }) }),
    [client, me, people, id, name],
  );
  return (
    <HouseholdContext value={opened}>
      <Opened
        server={server}
        footer={footer}
        onServerChanged={onServerChanged}
        serverUpdate={update}
      >
        <FrameContext
          value={{
            userMenu: userMenu(client),
            switcher,
            householdPage,
            devicesPage,
            serverUpdate: update,
          }}
        >
          <RouterProvider router={router} />
        </FrameContext>
      </Opened>
    </HouseholdContext>
  );
}

interface OpenedProps {
  server: ServerPlace | undefined;
  footer: ReactNode;
  onServerChanged: Props["onServerChanged"];
  serverUpdate: ReactNode;
  children: ReactNode;
}

function Opened({ server, footer, onServerChanged, serverUpdate, children }: OpenedProps) {
  const { client, name, people, me } = useHousehold();
  const isLoaded = useHouseholdState((s) => s.loaded);
  const refusal = useHouseholdState((s) => s.refusal);
  const isLate = useHouseholdState((s) => s.outage === "long");
  const retry = () => client.retry();
  if (refusal === "server-changed" && onServerChanged) return onServerChanged(retry);
  if (serverUpdate) return children;
  const hasGoneOffline = refusal === "server-too-old" && server?.isOnline === false;
  if (refusal && !hasGoneOffline) {
    return <Refused refusal={refusal} onRetry={retry} footer={footer} />;
  }
  if (isLoaded) return children;
  return (
    <Finding
      isLate={isLate || hasGoneOffline}
      footer={footer}
      {...(name && server && { household: { name, people, isOwner: me.role === "owner", server } })}
    />
  );
}

export const Outside = ({ footer, children }: { footer?: ReactNode; children: ReactNode }) => (
  <main className="outside">
    <Brand />
    <section className="card outside-card">{children}</section>
    {footer}
  </main>
);

interface FindingProps {
  isLate: boolean;
  footer?: ReactNode;
  household?: { name: string; people: Member[]; isOwner: boolean; server: ServerPlace };
}

export function Finding({ isLate, footer, household }: FindingProps) {
  if (!isLate) {
    return (
      <Outside footer={footer}>
        <ServerIcon />
        <h2 role="status">Connecting to your home server…</h2>
        <p>This can take a minute if its computer was just paired or turned on.</p>
      </Outside>
    );
  }
  const computer = household ? <strong>{household.server.label}</strong> : "its computer";
  if (household?.server.isOnline) {
    return (
      <Outside footer={footer}>
        <ServerIcon isOff />
        <h2 role="status">Can’t reach {household.name}’s server</h2>
        <p>
          {computer} is online, but this browser can’t connect to it. This page opens as soon as it
          can.
        </p>
        <ol>
          <li>Check this device’s own internet connection.</li>
          <li>Try another network. Some, such as at work, block connections like this one.</li>
          <li>If {computer} was just paired or turned on, give it a few minutes.</li>
        </ol>
      </Outside>
    );
  }
  const lastSeen = household?.server.lastSeen;
  return (
    <Outside footer={footer}>
      <ServerIcon isOff />
      <h2 role="status">
        {household ? `${household.name}’s server is offline` : "Your home server is offline"}
      </h2>
      <p>
        {household ? "Its" : "Your household’s"} accounts and records are kept on {computer}
        {lastSeen && `, which MoneyMap last heard from ${ago(lastSeen)}`}. This page opens as soon
        as it’s back.
      </p>
      {household && !household.isOwner ? (
        <p>
          Ask {ownersOf(household.people) || "an owner"} to check that it’s on and connected to the
          internet.
        </p>
      ) : (
        <ol>
          <li>Check that {computer} is on and connected to the internet.</li>
          <li>Wake it if it’s asleep, or plug it in if it’s a laptop running on battery.</li>
          <li>
            Check that MoneyMap Server is running on it. Restarting the computer starts it again.
          </li>
        </ol>
      )}
    </Outside>
  );
}

const ServerIcon = ({ isOff = false }) => (
  <div className={`empty-icon ${isOff ? "is-off" : ""}`}>
    <Icon name="server" size={22} />
  </div>
);

const ownersOf = (people: Member[]) =>
  people
    .filter(({ role, hasLeft }) => role === "owner" && !hasLeft)
    .map(({ name }) => name)
    .join(" or ");

const REFUSALS: Record<Refusal, [title: string, text: string]> = {
  "no-access": ["You don’t have access", "Ask an owner of the household to add you."],
  "bad-token": ["Your home server didn’t recognize you", "Reload the page to sign in again."],
  "signed-out": ["You’re signed out", "Reload the page to sign in again."],
  "server-too-old": ["Your home server needs an update", "Update MoneyMap Server, then try again."],
  "server-changed": ["Your records are on another computer", "Reload the page to connect to it."],
  "unknown-device": [
    "The household doesn’t know this device",
    "Ask one of its owners for a new invite link.",
  ],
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
      <ServerIcon isOff />
      <h2>{title}</h2>
      <p>{text}</p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        Try again
      </button>
    </Outside>
  );
}
