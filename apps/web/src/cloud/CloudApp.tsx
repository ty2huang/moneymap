import { Code } from "@connectrpc/connect";
import type { GetMeResponse } from "@moneymap/contract/cloud";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { OpenHousehold, Outside } from "../app/OpenHousehold";
import { Toasts, toast } from "../ui/toast";
import { HouseholdAccess, RENEW_EVERY_MS, trustServer } from "./access";
import { codeOf, fetchMe, fetchPeople } from "./api";
import { leave } from "./leave";
import { Onboarding } from "./Onboarding";
import { SecurityCodeDialog } from "./SecurityCodeDialog";
import { ServerChanged } from "./ServerChanged";
import { SignIn } from "./SignIn";
import { SignOut } from "./SignOut";

const RETRY_MS = 3000;
const PATIENT_RETRIES = 3;

const untilItWorks = {
  retry: true,
  retryDelay: RETRY_MS,
  staleTime: Number.POSITIVE_INFINITY,
} as const;

export function CloudApp() {
  const me = useQuery({
    queryKey: ["me"],
    queryFn: ({ signal }) => fetchMe(signal),
    ...untilItWorks,
  });

  let page: ReactNode;
  if (me.data === undefined) page = <Opening isLate={me.failureCount >= PATIENT_RETRIES} />;
  else if (!me.data) page = <SignIn />;
  else page = <SignedIn me={me.data} />;
  return (
    <>
      {page}
      <Toasts />
    </>
  );
}

function SignedIn({ me: { user, households } }: { me: GetMeResponse }) {
  const [household] = households;
  if (!user) throw new Error("The cloud didn't say who is signed in");
  if (!household) return <Onboarding user={user} />;
  return <OpenPaired key={household.id} householdId={household.id} userId={user.id} />;
}

function OpenPaired({ householdId, userId }: { householdId: string; userId: string }) {
  const queries = useQueryClient();
  const [access] = useState(() => new HouseholdAccess(householdId));
  const [isCheckingCode, setIsCheckingCode] = useState(false);
  const people = useQuery({
    queryKey: ["people", householdId],
    async queryFn({ signal }) {
      try {
        return await fetchPeople(householdId, signal);
      } catch (error) {
        // Signed out or removed since the app opened, so it has to look again at who's here.
        if ([Code.Unauthenticated, Code.NotFound].includes(codeOf(error))) {
          void queries.invalidateQueries({ queryKey: ["me"] });
        }
        throw error;
      }
    },
    ...untilItWorks,
  });
  const me = people.data?.find((person) => person.userId === userId);
  if (!people.data || !me) return <Opening isLate={people.failureCount >= PATIENT_RETRIES} />;
  return (
    <>
      <OpenHousehold
        me={me}
        people={people.data}
        getAccess={access.get}
        renewEveryMs={RENEW_EVERY_MS}
        footer={<SignOut />}
        onServerChanged={(retry) => {
          const { serverKey } = access;
          if (!serverKey) throw new Error("The cloud didn't say which computer it is");
          const trust = () => {
            trustServer(householdId, serverKey);
            retry();
          };
          return <ServerChanged serverKey={serverKey} onTrust={trust} footer={<SignOut />} />;
        }}
        userMenu={(client) => ({
          label: "Your account",
          entries: [
            {
              label: "Check your connection",
              icon: "shield",
              onAction: () => setIsCheckingCode(true),
            },
            {
              label: "Sign out",
              icon: "logout",
              onAction() {
                if (client.store.getState().unsaved) {
                  toast("You can sign out once your changes are saved.", "info");
                } else void leave();
              },
            },
          ],
        })}
      />
      {isCheckingCode && access.serverKey && (
        <SecurityCodeDialog
          serverKey={access.serverKey}
          onClose={() => setIsCheckingCode(false)}
          returnFocus={() => document.querySelector<HTMLElement>(".user-btn")}
        />
      )}
    </>
  );
}

const Opening = ({ isLate }: { isLate: boolean }) => (
  <Outside>
    <h2 role="status">{isLate ? "Can’t reach MoneyMap" : "Opening MoneyMap…"}</h2>
    {isLate && <p>Check your internet connection. This page opens as soon as it’s back.</p>}
  </Outside>
);
