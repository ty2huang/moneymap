import type { GetMeResponse, User } from "@moneymap/contract/cloud";
import { useState } from "react";
import { showFirstPage } from "../app/OpenHousehold";
import { Invitation } from "./Invitation";
import { openedInvite } from "./invite";
import { Onboarding } from "./Onboarding";
import { PairedHousehold } from "./PairedHousehold";

type Page = { is: "household" } | { is: "another" } | { is: "invite"; code: string };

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

  if (page.is === "invite") {
    const close = () => {
      setPage(HOUSEHOLD);
      showFirstPage();
    };
    return <Invitation key={page.code} user={user} code={page.code} onClose={close} />;
  }
  const household = households.find(({ id }) => id === chosenId) ?? households[0];
  if (!household || page.is === "another") {
    return (
      <Onboarding
        user={user}
        waitingFor={waitingFor}
        onInvite={(code) => setPage({ is: "invite", code })}
        onCreated={open}
        onBack={household && (() => setPage(HOUSEHOLD))}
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
      onAnother={() => setPage({ is: "another" })}
    />
  );
}
