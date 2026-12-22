import {
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Navigate,
  RouterProvider,
} from "@tanstack/react-router";
import { type ReactNode, useMemo, useState } from "react";
import { type Access, HouseholdClient, type Refusal } from "../data/client";
import type { Member } from "../data/model";
import { TransactionsPage } from "../transactions/TransactionsPage";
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
  notFoundComponent: () => <Navigate to="/transactions" replace />,
});
const transactions = createRoute({
  getParentRoute: () => root,
  path: "/transactions",
  component: TransactionsPage,
});
const router = createRouter({
  routeTree: root.addChildren([transactions]),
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
  userMenu: (client: HouseholdClient) => UserMenu;
}

// Give it a key that changes with the person or the household, because it keeps the first getAccess.
export function OpenHousehold({ me, people, getAccess, renewEveryMs, userMenu }: Props) {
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
      <Opened>
        <RouterProvider router={router} context={{ userMenu: userMenu(client) }} />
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

export const Outside = ({ children }: { children: ReactNode }) => (
  <main className="outside">
    <Brand />
    <section className="card notice">{children}</section>
  </main>
);

export function Finding({ isLate }: { isLate: boolean }) {
  if (!isLate) {
    return (
      <Outside>
        <h2 role="status">Connecting to your home server…</h2>
        <p>This can take a minute if its computer was just paired or turned on.</p>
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
  "bad-token": ["Your home server didn’t recognize you", "Reload the page to sign in again."],
  "signed-out": ["You’re signed out", "Reload the page to sign in again."],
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
