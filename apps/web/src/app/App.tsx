/*
 * Finds the home server, who's using the app, and then their household. There's no sign-in yet: the server lists the household's
 * members, and people choose who they are.
 */
import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Navigate,
  RouterProvider,
} from "@tanstack/react-router";
import { type ReactNode, useEffect, useMemo, useState } from "react";
import { HouseholdClient, type Refusal } from "../data/client";
import type { Member } from "../data/model";
import { fetchPeople, localToken, rememberedPerson, rememberPerson } from "../data/people";
import { TransactionsPage } from "../transactions/TransactionsPage";
import { Toasts } from "../ui/toast";
import { Avatar } from "./Avatar";
import { Brand } from "./Brand";
import { HouseholdContext, useHousehold, useHouseholdState } from "./household";
import { Shell } from "./Shell";

const APP_VERSION = "0.1.0";
const RETRY_MS = 2000;
/* A computer that has just been turned on takes a while to start its server. */
const STARTING_MS = 60_000;

/* ---------- Pages ---------- */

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
  component: TransactionsPage,
});
const router = createRouter({
  routeTree: root.addChildren([transactions]),
  context: { onSwitchPerson: () => {} },
});

declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}

/* ---------- Getting there ---------- */

export function App() {
  const [people, setPeople] = useState<Member[] | null>(null);
  const [me, setMe] = useState<Member | null>(null);
  const [since] = useState(() => Date.now());

  useEffect(() => {
    if (people) return;
    const abort = new AbortController();
    let retry: ReturnType<typeof setTimeout>;
    const look = async () => {
      try {
        const found = await fetchPeople(abort.signal);
        setPeople(found);
        setMe(rememberedPerson(found) ?? (found.length === 1 ? (found[0] ?? null) : null));
      } catch {
        if (!abort.signal.aborted) retry = setTimeout(look, RETRY_MS);
      }
    };
    void look();
    return () => {
      abort.abort();
      clearTimeout(retry);
    };
  }, [people]);

  function choose(person: Member) {
    rememberPerson(person);
    setMe(person);
  }

  let page: ReactNode;
  if (!people) page = <Finding since={since} />;
  else if (!me) page = <WhoAreYou people={people} onChoose={choose} />;
  else page = <OpenHousehold key={me.userId} me={me} people={people} onSwitch={choose} />;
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
  useEffect(() => {
    client.start();
    const warn = (e: BeforeUnloadEvent) => {
      if (client.store.getState().unsaved) e.preventDefault();
    };
    window.addEventListener("beforeunload", warn);
    return () => {
      window.removeEventListener("beforeunload", warn);
      client.stop();
    };
  }, [client]);

  const household = useMemo(() => ({ client, me, people }), [client, me, people]);
  const context: RouterContext = {
    onSwitchPerson(userId) {
      const person = people.find((p) => p.userId === userId);
      if (person && person !== me) onSwitch(person);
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

/** Once the records have arrived, they stay on screen while it reconnects. */
function Opened({ children }: { children: ReactNode }) {
  const { client } = useHousehold();
  const isLoaded = useHouseholdState((s) => s.loaded);
  const refusal = useHouseholdState((s) => s.refusal);
  const [since] = useState(() => Date.now());
  if (refusal) return <Refused refusal={refusal} onRetry={() => client.retry()} />;
  return isLoaded ? children : <Finding since={since} />;
}

/* ---------- Instead of a page ---------- */

const Outside = ({ children }: { children: ReactNode }) => (
  <main className="outside">
    <Brand />
    <section className="card notice">{children}</section>
  </main>
);

function Finding({ since }: { since: number }) {
  const [isLate, setIsLate] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setIsLate(true), since + STARTING_MS - Date.now());
    return () => clearTimeout(timer);
  }, [since]);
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
