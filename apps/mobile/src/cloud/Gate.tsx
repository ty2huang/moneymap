import { Code } from "@connectrpc/connect";
import { codeOf, PATIENT_RETRIES } from "@moneymap/client/cloud/calls";
import type { GetMeResponse, User } from "@moneymap/contract/cloud";
import type { UseQueryResult } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { useStore } from "zustand";
import { OpenHousehold } from "../household/OpenHousehold";
import { Button } from "../ui/Button";
import { Outside } from "../ui/Outside";
import { signOut } from "./api";
import { chosenHousehold } from "./chosenHousehold";
import { NoHousehold } from "./NoHousehold";
import { SignIn } from "./SignIn";
import { session } from "./session";
import { useMe } from "./useMe";

// Shows the app's own pages only once a household's records are open.
export function Gate({ children }: { children: ReactNode }) {
  const isSignedIn = useStore(session, (s) => s.token !== null);
  return isSignedIn ? <Person>{children}</Person> : <SignIn />;
}

function Person({ children }: { children: ReactNode }) {
  const query = useMe();
  const me = query.data;
  if (!me?.user) return <Opening isLate={isLate(query)} onSignOut={signOut} />;
  return (
    <InHousehold user={me.user} me={me}>
      {children}
    </InHousehold>
  );
}

interface InHouseholdProps {
  user: User;
  me: GetMeResponse;
  children: ReactNode;
}

function InHousehold({ user, me: { households, waitingFor }, children }: InHouseholdProps) {
  const chosen = useStore(chosenHousehold, (s) => s.id);
  const household = households.find(({ id }) => id === chosen) ?? households[0];
  if (!household) return <NoHousehold user={user} waitingFor={waitingFor} />;
  return (
    <OpenHousehold
      key={household.id}
      household={household}
      others={households.filter(({ id }) => id !== household.id)}
      user={user}
    >
      {children}
    </OpenHousehold>
  );
}

// A paused one waits for the phone to be online. One that got no answer has already taken long.
export const isLate = ({ failureCount, failureReason, fetchStatus }: UseQueryResult) =>
  failureCount >= PATIENT_RETRIES ||
  fetchStatus === "paused" ||
  (failureCount > 0 && codeOf(failureReason) === Code.DeadlineExceeded);

interface OpeningProps {
  isLate: boolean;
  onSignOut: () => void;
}

export const Opening = ({ isLate, onSignOut }: OpeningProps) =>
  isLate ? (
    <Outside
      icon="alert"
      isOff
      title="Can’t reach MoneyMap"
      text="Check your internet connection. This page opens as soon as it’s back."
      footer={<Button label="Sign out" look="ghost" onPress={onSignOut} />}
    />
  ) : (
    <Outside title="Opening MoneyMap…" />
  );
