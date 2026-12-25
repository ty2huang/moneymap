import type { GetMeResponse, User } from "@moneymap/contract/cloud";
import type { ReactNode } from "react";
import { useStore } from "zustand";
import { OpenHousehold } from "../household/OpenHousehold";
import { signOut } from "./api";
import { chosenHousehold } from "./chosenHousehold";
import { NoHousehold } from "./NoHousehold";
import { isLate, Opening } from "./Opening";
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
