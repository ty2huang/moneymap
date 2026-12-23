import { useQuery } from "@tanstack/react-query";
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Navigate,
  RouterProvider,
} from "@tanstack/react-router";
import { type ReactNode, useMemo, useState } from "react";
import { AccountsPage } from "../accounts/AccountsPage";
import { CategoriesPage } from "../categories/CategoriesPage";
import { HouseholdClient, type Refusal } from "../data/client";
import type { Member } from "../data/model";
import { fetchPeople, localToken, rememberedPersonId, rememberPerson } from "../data/people";
import { TransactionsPage } from "../transactions/TransactionsPage";
import { Toasts, toast } from "../ui/toast";
import { Avatar } from "./Avatar";
import { Brand } from "./Brand";
import { HouseholdContext, useHousehold, useHouseholdState } from "./household";
import { Shell } from "./Shell";

const APP_VERSION = "0.1.0";
const RETRY_MS = 2000;
// About a minute, because a computer that was just turned on takes a while to start its server.
const PATIENT_RETRIES = 30;

interface RouterContext {
  onSwitchPerson: (userId: string) => void;
}
const root = createRootRouteWithContext<RouterContext>()({
  component: function Root() {
    const { onSwitchPerson } = root.useRouteContext();
    return <Shell onSwitchPerson={onSwitchPerson} />;
  },
  notFoundComponent: () => <Navigate to="/transactions" replace />,
});
const transactions = createRoute({
  getParentRoute: () => root,
  path: "/transactions",
  // The account to show first. The filter can be changed on the page.
  validateSearch: ({ account }: Record<string, unknown>): { account?: string } =>
    typeof account === "string" ? { account } : {},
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
const categories = createRoute({
  getParentRoute: () => root,
  path: "/categories",
  component: CategoriesPage,
});
const router = createRouter({
  routeTree: root.addChildren([transactions, accounts, categories]),
  context: { onSwitchPerson: () => {} },
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

export function App() {
  const people = useQuery({
    queryKey: ["people"],
    queryFn: ({ signal }) => fetchPeople(signal),
    retry: true,
    retryDelay: RETRY_MS,
    networkMode: "always",
    staleTime: Number.POSITIVE_INFINITY,
  });
  const [chosenId, setChosenId] = useState(rememberedPersonId);
  const only = people.data?.length === 1 ? people.data[0] : undefined;
  const me = people.data?.find((p) => p.userId === chosenId) ?? only;

  function choose(person: Member) {
    rememberPerson(person);
    setChosenId(person.userId);
  }

  let page: ReactNode;
  if (!people.data) page = <Finding isLate={people.failureCount >= PATIENT_RETRIES} />;
  else if (!me) page = <WhoAreYou people={people.data} onChoose={choose} />;
  else page = <OpenHousehold key={me.userId} me={me} people={people.data} onSwitch={choose} />;
  return (
    <>
      {page}
      <Toasts />
    </>
  );
}

function OpenHousehold(props: { me: Member; people: Member[]; onSwitch: (p: Member) => void }) {
  const { me, people, onSwitch } = props;
  const [client] = useState(() => {
    const url = new URL("/ws", window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return new HouseholdClient({
      url: url.href,
      getToken: () => localToken(me),
      appVersion: APP_VERSION,
    });
  });
  const household = useMemo(() => ({ client, me, people }), [client, me, people]);
  const context: RouterContext = {
    onSwitchPerson(userId) {
      const person = people.find((p) => p.userId === userId);
      if (!person || person === me) return;
      if (client.store.getState().unsaved) {
        toast("You can switch once your changes are saved.", "info");
      } else onSwitch(person);
    },
  };
  return (
    <HouseholdContext value={household}>
      <Opened>
        <RouterProvider router={router} context={context} />
      </Opened>
    </HouseholdContext>
  );
}

function Opened({ children }: { children: ReactNode }) {
  const { client } = useHousehold();
  const isLoaded = useHouseholdState((s) => s.loaded);
  const refusal = useHouseholdState((s) => s.refusal);
  const isLate = useHouseholdState((s) => s.outage === "long");
  if (refusal) return <Refused refusal={refusal} onRetry={() => client.retry()} />;
  return isLoaded ? children : <Finding isLate={isLate} />;
}

const Outside = ({ children }: { children: ReactNode }) => (
  <main className="outside">
    <Brand />
    <section className="card notice">{children}</section>
  </main>
);

function Finding({ isLate }: { isLate: boolean }) {
  if (!isLate) {
    return (
      <Outside>
        <h2 role="status">Connecting to your home server…</h2>
        <p>This can take a minute if its computer was just turned on.</p>
      </Outside>
    );
  }
  return (
    <Outside>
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
  "bad-token": ["Your home server didn’t recognize you", "Reload the page to choose who you are."],
  "server-too-old": ["Your home server needs an update", "Update MoneyMap Server, then try again."],
  "app-too-old": ["There’s a newer MoneyMap", "Reload the page to get it."],
};

function Refused({ refusal, onRetry }: { refusal: Refusal; onRetry: () => void }) {
  const [title, text] = REFUSALS[refusal];
  return (
    <Outside>
      <h2>{title}</h2>
      <p>{text}</p>
      <button type="button" className="btn btn-primary" onClick={onRetry}>
        Try again
      </button>
    </Outside>
  );
}

function WhoAreYou({ people, onChoose }: { people: Member[]; onChoose: (p: Member) => void }) {
  return (
    <Outside>
      <h2>Who’s using MoneyMap?</h2>
      <p>This browser will remember. You can switch in the corner of the sidebar.</p>
      <ul className="people">
        {people.map((person) => (
          <li key={person.userId}>
            <button type="button" className="user-btn" onClick={() => onChoose(person)}>
              <Avatar person={person} />
              <span className="user-name">{person.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </Outside>
  );
}
