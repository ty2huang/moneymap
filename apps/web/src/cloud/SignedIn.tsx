import type { GetMeResponse, User } from "@moneymap/contract/cloud";
import { useState } from "react";
import { showFirstPage } from "../app/OpenHousehold";
import { Invitation } from "./Invitation";
import { openedInvite } from "./invite";
import { Onboarding } from "./Onboarding";
import { PairedHousehold } from "./PairedHousehold";

type Page =
  { is: "household"; typedInvite?: string } | { is: "invite"; code: string; isTyped?: boolean };

const HOUSEHOLD: Page = { is: "household" };
const storageKey = (userId: string) => `moneymap.household.${userId}`;

export function SignedIn({ user, me }: { user: User; me: GetMeResponse }) {
  const { households, waitingFor } = me;
  const [chosenId, setChosenId] = useState(() => localStorage.getItem(storageKey(user.id)));
  const [page, setPage] = useState<Page>(() => {
    const code = openedInvite();
    return code === null ? HOUSEHOLD : { is: "invite", code };
  });

  function open(householdId: string) {
    localStorage.setItem(storageKey(user.id), householdId);
    setChosenId(householdId);
    setPage(HOUSEHOLD);
    showFirstPage();
  }

  const household = households.find(({ id }) => id === chosenId) ?? households[0];
  if (page.is === "invite") {
    const close = () => {
      setPage(HOUSEHOLD);
      showFirstPage();
    };
    const correct = () => setPage({ is: "household", typedInvite: page.code });
    return (
      <Invitation
        key={page.code}
        user={user}
        code={page.code}
        onCorrect={page.isTyped && !household ? correct : undefined}
        onClose={close}
      />
    );
  }
  if (!household) {
    return (
      <Onboarding
        user={user}
        waitingFor={waitingFor}
        typedInvite={page.typedInvite}
        onInvite={(code) => setPage({ is: "invite", code, isTyped: true })}
        onCreated={open}
      />
    );
  }
  return (
    <PairedHousehold
      key={household.id}
      household={household}
      households={households}
      user={user}
      onOpen={open}
      waitingFor={waitingFor}
      onInvite={(code) => setPage({ is: "invite", code })}
    />
  );
}
