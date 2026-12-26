import type { ReactNode } from "react";
import { useStore } from "zustand";
import { OpenHousehold } from "../household/OpenHousehold";
import { signOut } from "./api";
import { chosenHousehold } from "./chosenHousehold";
import { DeviceGate } from "./DeviceGate";
import { NoHousehold } from "./NoHousehold";
import { isLate, Opening } from "./Opening";
import { SignIn } from "./SignIn";
import { session } from "./session";
import { useLinked } from "./useDevices";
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
    <DeviceGate user={me.user} me={me} isMeLate={isLate(query)}>
      <InHousehold>{children}</InHousehold>
    </DeviceGate>
  );
}

function InHousehold({ children }: { children: ReactNode }) {
  const { user, households, waitingFor } = useLinked();
  const chosen = useStore(chosenHousehold, (s) => s.id);
  const open = households.filter(({ needsInvite }) => !needsInvite);
  const lockedOut = households.filter(({ needsInvite }) => needsInvite);
  const household = open.find(({ id }) => id === chosen) ?? open[0];
  if (!household) return <NoHousehold lockedOut={lockedOut} waitingFor={waitingFor} />;
  return (
    <OpenHousehold
      key={household.id}
      household={household}
      others={open.filter(({ id }) => id !== household.id)}
      user={user}
    >
      {children}
    </OpenHousehold>
  );
}
