import type { GetMeResponse, User } from "@moneymap/contract/cloud";
import { useState } from "react";
import { showFirstPage } from "../app/OpenHousehold";
import { Invitation } from "./Invitation";
import { forgetInvite, openedInvite } from "./invite";
import { Onboarding } from "./Onboarding";
import { PairedHousehold } from "./PairedHousehold";

type Page =
  | { is: "household"; typedInvite?: string }
  | { is: "backIn" }
  | { is: "invite"; secret: string; isTyped?: boolean };

const HOUSEHOLD: Page = { is: "household" };
const storageKey = (userId: string) => `moneymap.household.${userId}`;

export function SignedIn({ user, me }: { user: User; me: GetMeResponse }) {
  const { waitingFor } = me;
  const households = me.households.filter(({ needsInvite }) => !needsInvite);
  const lockedOut = me.households.filter(({ needsInvite }) => needsInvite);
  const [chosenId, setChosenId] = useState(() => localStorage.getItem(storageKey(user.id)));
  const [page, setPage] = useState<Page>(() => {
    const secret = openedInvite();
    return secret === null ? HOUSEHOLD : { is: "invite", secret };
  });

  function open(householdId: string) {
    localStorage.setItem(storageKey(user.id), householdId);
    setChosenId(householdId);
    setPage(HOUSEHOLD);
    showFirstPage();
  }

  // Otherwise that page would come back by itself if it happens again.
  if (page.is === "backIn" && !lockedOut.length) setPage(HOUSEHOLD);

  const household = households.find(({ id }) => id === chosenId) ?? households[0];
  if (page.is === "invite") {
    const { secret, isTyped } = page;
    const close = () => {
      setPage(HOUSEHOLD);
      forgetInvite();
      showFirstPage();
    };
    const correct = () => setPage({ is: "household", typedInvite: secret });
    return (
      <Invitation
        key={secret}
        secret={secret}
        onCorrect={isTyped && !household ? correct : undefined}
        onClose={close}
      />
    );
  }
  if (!household || page.is === "backIn") {
    return (
      <Onboarding
        user={user}
        lockedOut={lockedOut}
        waitingFor={waitingFor}
        typedInvite={page.is === "household" ? page.typedInvite : undefined}
        onInvite={(secret) => setPage({ is: "invite", secret, isTyped: true })}
        onOpen={open}
        onClose={household && (() => setPage(HOUSEHOLD))}
      />
    );
  }
  return (
    <PairedHousehold
      key={household.id}
      household={household}
      households={households}
      lockedOut={lockedOut}
      user={user}
      onOpen={open}
      waitingFor={waitingFor}
      onInvite={(secret) => setPage({ is: "invite", secret })}
      onLockedOut={() => setPage({ is: "backIn" })}
    />
  );
}
