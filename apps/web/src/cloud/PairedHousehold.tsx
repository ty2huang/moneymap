import { timestampDate } from "@bufbuild/protobuf/wkt";
import { type Household, ServerState, type User } from "@moneymap/contract/cloud";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { OpenHousehold } from "../app/OpenHousehold";
import { ROLES, type Switcher } from "../app/Shell";
import { AccessRefused, type GetAccess, type HouseholdClient } from "../data/client";
import type { MenuEntry } from "../ui/Menu";
import { HouseholdAccess, RENEW_EVERY_MS, trustServer } from "./access";
import { PATIENT_RETRIES } from "./api";
import { CreateHouseholdDialog } from "./CreateHousehold";
import { HouseholdPage } from "./HouseholdPage";
import { roleOf, useHouseholdDetails } from "./householdDetails";
import { JoinHouseholdDialog } from "./JoinHousehold";
import { leave } from "./leave";
import { BackButton, OnboardLayout } from "./Onboarding";
import { Opening } from "./Opening";
import { OutsideActions } from "./OutsideActions";
import { onceSaved } from "./onceSaved";
import { RequestDialog } from "./RequestDialog";
import { SecurityCodeDialog } from "./SecurityCodeDialog";
import { ServerChanged } from "./ServerChanged";
import { SignOut } from "./SignOut";

interface Props {
  household: Household;
  // All of the person's households, this one included.
  households: Household[];
  user: User;
  // The ones the person asked to join.
  waitingFor: Household[];
  onOpen: (householdId: string) => void;
  onInvite: (code: string) => void;
}

const switcherButton = () => document.querySelector<HTMLElement>(".hh-switcher");

export function PairedHousehold(props: Props) {
  const { household, households, user, waitingFor, onOpen, onInvite } = props;
  const householdId = household.id;
  const queries = useQueryClient();
  const [access] = useState(() => new HouseholdAccess(householdId));
  // The household page is also here for when its computer can't be reached.
  const [isManaging, setIsManaging] = useState(false);
  const [open, setOpen] = useState<"create" | "join" | { waitingFor: Household } | null>(null);
  const close = () => setOpen(null);
  const [keyToCheck, setKeyToCheck] = useState<Uint8Array | null>(null);
  const { data: details, failureCount } = useHouseholdDetails(householdId);
  const me = details?.people.find((person) => person.userId === user.id);
  if (!details || !me) return <Opening isLate={failureCount >= PATIENT_RETRIES} />;

  const { server } = details.household ?? {};
  const householdPage = <HouseholdPage householdId={householdId} userId={user.id} />;
  if (isManaging) {
    return (
      <OnboardLayout user={user} width="page">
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

  function switcherOf(client: HouseholdClient): Switcher {
    return {
      current: household.name,
      onOpen: () => void queries.invalidateQueries({ queryKey: ["me"] }),
      entries: [
        ...households.map(({ id, name, myRole, server }) => ({
          id,
          label: name,
          meta:
            // This one is open, whatever the cloud last said.
            id !== householdId && server?.state === ServerState.OFFLINE ? (
              <span className="state is-off">Offline</span>
            ) : (
              ROLES[roleOf(myRole)]
            ),
          isActive: id === householdId,
          onAction: () => {
            if (id !== householdId) onceSaved(client, "switch", () => onOpen(id));
          },
        })),
        ...(waitingFor.length ? [{ divider: "waiting", header: "Waiting to be let in" }] : []),
        ...waitingFor.map((asked) => ({
          id: asked.id,
          label: asked.name,
          icon: "clock" as const,
          meta: "Waiting",
          onAction: () => setOpen({ waitingFor: asked }),
        })),
        { divider: "add" },
        {
          label: "Create a household",
          icon: "plus",
          onAction: () => onceSaved(client, "do that", () => setOpen("create")),
        },
        {
          label: "Join with a code",
          icon: "key",
          onAction: () => onceSaved(client, "do that", () => setOpen("join")),
        },
      ],
    };
  }

  function menuOf(client: HouseholdClient): MenuEntry[] {
    return [
      {
        label: "Check your connection",
        icon: "shield",
        onAction: () => setKeyToCheck(client.serverKey),
      },
      {
        label: "Sign out",
        icon: "logout",
        onAction: () => onceSaved(client, "sign out", () => void leave()),
      },
    ];
  }

  return (
    <>
      <OpenHousehold
        me={me}
        people={details.people}
        name={household.name}
        switcher={switcherOf}
        server={
          server && {
            label: server.label,
            isOnline: server.state === ServerState.ONLINE,
            ...(server.lastSeenAt && { lastSeen: timestampDate(server.lastSeenAt) }),
          }
        }
        getAccess={getAccess}
        renewEveryMs={RENEW_EVERY_MS}
        footer={
          <OutsideActions
            householdId={householdId}
            others={households.filter(({ id }) => id !== householdId)}
            onOpen={onOpen}
            onManage={() => setIsManaging(true)}
          />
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
        userMenu={(client) => ({
          detail: user.email,
          label: "Your account",
          header: (
            <>
              <strong>{user.name}</strong>
              <br />
              {user.email}
            </>
          ),
          entries: menuOf(client),
        })}
      />
      {open === "create" && (
        <CreateHouseholdDialog
          user={user}
          onCreated={onOpen}
          onClose={close}
          returnFocus={switcherButton}
        />
      )}
      {open === "join" && (
        <JoinHouseholdDialog onInvite={onInvite} onClose={close} returnFocus={switcherButton} />
      )}
      {open !== null && typeof open === "object" && (
        <RequestDialog household={open.waitingFor} onClose={close} returnFocus={switcherButton} />
      )}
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
