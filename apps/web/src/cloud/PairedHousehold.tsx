import type { Household, User } from "@moneymap/contract/cloud";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { OpenHousehold } from "../app/OpenHousehold";
import { ROLES } from "../app/Shell";
import { AccessRefused, type GetAccess, type HouseholdClient } from "../data/client";
import { Icon } from "../ui/Icon";
import type { MenuEntry } from "../ui/Menu";
import { toast } from "../ui/toast";
import { HouseholdAccess, RENEW_EVERY_MS, trustServer } from "./access";
import { PATIENT_RETRIES } from "./api";
import { HouseholdPage } from "./HouseholdPage";
import { roleOf, useHouseholdDetails } from "./householdDetails";
import { leave } from "./leave";
import { BackButton, OnboardLayout } from "./Onboarding";
import { Opening } from "./Opening";
import { SecurityCodeDialog } from "./SecurityCodeDialog";
import { ServerChanged } from "./ServerChanged";
import { SignOut } from "./SignOut";

interface Props {
  household: Household;
  // All of the person's households, this one included.
  households: Household[];
  user: User;
  onOpen: (householdId: string) => void;
  onAnother: () => void;
}

export function PairedHousehold({ household, households, user, onOpen, onAnother }: Props) {
  const householdId = household.id;
  const queries = useQueryClient();
  const [access] = useState(() => new HouseholdAccess(householdId));
  // The household page is also here for when its computer can't be reached.
  const [isManaging, setIsManaging] = useState(false);
  const [keyToCheck, setKeyToCheck] = useState<Uint8Array | null>(null);
  const { data: details, failureCount } = useHouseholdDetails(householdId);
  const me = details?.people.find((person) => person.userId === user.id);
  if (!details || !me) return <Opening isLate={failureCount >= PATIENT_RETRIES} />;

  const householdPage = <HouseholdPage householdId={householdId} userId={user.id} />;
  if (isManaging) {
    return (
      <OnboardLayout user={user} isWide>
        <BackButton onClick={() => setIsManaging(false)} />
        {householdPage}
      </OnboardLayout>
    );
  }

  const getAccess: GetAccess = async (options) => {
    try {
      return await access.get(options);
    } catch (error) {
      if (error instanceof AccessRefused && error.refusal === "no-access") {
        void queries.invalidateQueries({ queryKey: ["me"] });
      }
      throw error;
    }
  };

  function menuOf(client: HouseholdClient): MenuEntry[] {
    const onceSaved = (what: string, action: () => void) => () => {
      if (!client.store.getState().unsaved) action();
      else toast(`You can ${what} once your changes are saved.`, "info");
    };
    const others: MenuEntry[] =
      households.length > 1
        ? [
            ...households.map(({ id, name, myRole }) => ({
              id,
              label: name,
              meta: ROLES[roleOf(myRole)],
              isActive: id === householdId,
              onAction: onceSaved("switch", () => onOpen(id)),
            })),
            { divider: "households" },
          ]
        : [];
    return [
      ...others,
      {
        label: "Create or join another household",
        icon: "plus",
        onAction: onceSaved("do that", onAnother),
      },
      {
        label: "Check your connection",
        icon: "shield",
        onAction: () => setKeyToCheck(client.serverKey),
      },
      {
        label: "Sign out",
        icon: "logout",
        onAction: onceSaved("sign out", () => void leave()),
      },
    ];
  }

  return (
    <>
      <OpenHousehold
        me={me}
        people={details.people}
        getAccess={getAccess}
        renewEveryMs={RENEW_EVERY_MS}
        footer={
          <div className="outside-actions">
            {households
              .filter(({ id }) => id !== householdId)
              .map(({ id, name }) => (
                <button
                  key={id}
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => onOpen(id)}
                >
                  Open {name}
                </button>
              ))}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => setIsManaging(true)}
            >
              <Icon name="users" size={16} /> Manage household
            </button>
            <SignOut />
          </div>
        }
        onServerChanged={(retry) => {
          const { serverKey } = access;
          if (!serverKey) throw new Error("The cloud didn't say which computer it is");
          const trust = () => {
            trustServer(householdId, serverKey);
            retry();
          };
          return <ServerChanged serverKey={serverKey} onTrust={trust} footer={<SignOut />} />;
        }}
        householdPage={{
          content: householdPage,
          waiting: details.joinRequests.length,
        }}
        userMenu={(client) => ({ label: "Your account", entries: menuOf(client) })}
      />
      {keyToCheck && (
        <SecurityCodeDialog
          serverKey={keyToCheck}
          onClose={() => setKeyToCheck(null)}
          returnFocus={() => document.querySelector<HTMLElement>(".user-btn")}
        />
      )}
    </>
  );
}
