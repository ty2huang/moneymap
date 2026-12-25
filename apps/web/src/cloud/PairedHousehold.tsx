import { timestampDate } from "@bufbuild/protobuf/wkt";
import { HouseholdAccess, RENEW_EVERY_MS } from "@moneymap/client/cloud/access";
import { PATIENT_RETRIES } from "@moneymap/client/cloud/calls";
import { roleOf } from "@moneymap/client/cloud/members";
import { isServerOnline, issueOf, needsUpdate } from "@moneymap/client/cloud/serverStates";
import { AccessRefused, type GetAccess, type HouseholdClient } from "@moneymap/client/data/client";
import { type Household, ServerState, type User } from "@moneymap/contract/cloud";
import { useQueryClient } from "@tanstack/react-query";
import { type ComponentProps, useState } from "react";
import { OpenHousehold } from "../app/OpenHousehold";
import { ROLES, type Switcher } from "../app/Shell";
import type { MenuEntry } from "../ui/Menu";
import { accessTokens } from "./api";
import { CreateHouseholdDialog } from "./CreateHousehold";
import { HouseholdPage } from "./HouseholdPage";
import { useHouseholdDetails } from "./householdDetails";
import { JoinHouseholdDialog } from "./JoinHousehold";
import { knownServers } from "./knownServers";
import { leave } from "./leave";
import { BackButton, OnboardLayout } from "./Onboarding";
import { Opening } from "./Opening";
import { OutsideActions } from "./OutsideActions";
import { onceSaved } from "./onceSaved";
import { RequestDialog } from "./RequestDialog";
import { SecurityCodeDialog } from "./SecurityCodeDialog";
import { ServerChanged } from "./ServerChanged";
import { ServerUpdate } from "./ServerUpdate";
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
  // The household page is also here for when its computer can't be reached.
  const [isManaging, setIsManaging] = useState(false);
  const [open, setOpen] = useState<"create" | "join" | { waitingFor: Household } | null>(null);
  const close = () => setOpen(null);
  const [keyToCheck, setKeyToCheck] = useState<Uint8Array | null>(null);
  const { data: details, failureCount } = useHouseholdDetails(householdId);
  const me = details?.people.find((person) => person.userId === user.id);
  if (!details || !me) return <Opening isLate={failureCount >= PATIENT_RETRIES} />;

  const { server, move } = details.household ?? {};
  const isUpdating = server?.state === ServerState.UPDATING;
  const isOwner = me.role === "owner";
  const owners = details.people.filter(({ role, hasLeft }) => role === "owner" && !hasLeft);
  // While it's offline, that comes first.
  const serverUpdate =
    server && (isUpdating || (isServerOnline(server) && needsUpdate(server))) ? (
      <ServerUpdate
        householdId={householdId}
        name={household.name}
        server={server}
        move={move}
        owners={isOwner ? null : owners}
      />
    ) : null;
  const householdPage = <HouseholdPage householdId={householdId} userId={user.id} />;
  if (isManaging) {
    return (
      <OnboardLayout user={user} width="page">
        <BackButton onClick={() => setIsManaging(false)} />
        {householdPage}
      </OnboardLayout>
    );
  }

  function switcherOf(client: HouseholdClient): Switcher {
    return {
      current: household.name,
      issue: serverUpdate
        ? `its server ${isUpdating ? "is updating" : move ? "is moving" : "needs an update"}`
        : undefined,
      onOpen: () => void queries.invalidateQueries({ queryKey: ["me"] }),
      entries: [
        ...households.map((one) => {
          const isOpen = one.id === householdId;
          // Otherwise its records are open, whatever the cloud last said.
          const issue = isOpen ? serverUpdate && server && issueOf(server) : issueIn(one);
          return {
            id: one.id,
            label: one.name,
            meta: issue ? <span className="state is-off">{issue}</span> : ROLES[roleOf(one.myRole)],
            isActive: isOpen,
            onAction: () => {
              if (!isOpen) onceSaved(client, "switch", () => onOpen(one.id));
            },
          };
        }),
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
    const { serverKey } = client;
    return [
      ...(serverKey
        ? [
            {
              label: "Check your connection",
              icon: "shield" as const,
              onAction: () => setKeyToCheck(serverKey),
            },
          ]
        : []),
      {
        label: "Sign out",
        icon: "logout",
        onAction: () => onceSaved(client, "sign out", () => void leave()),
      },
    ];
  }

  return (
    <>
      <Connected
        householdId={householdId}
        me={me}
        people={details.people}
        name={household.name}
        switcher={switcherOf}
        server={
          server && {
            label: server.label,
            isOnline: isServerOnline(server),
            isTooOld: needsUpdate(server),
            ...(server.lastSeenAt && { lastSeen: timestampDate(server.lastSeenAt) }),
          }
        }
        footer={
          <OutsideActions
            householdId={householdId}
            others={households.filter(({ id }) => id !== householdId)}
            onOpen={onOpen}
            onManage={() => setIsManaging(true)}
          />
        }
        serverUpdate={serverUpdate}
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

const issueIn = ({ server }: Household) => server && issueOf(server);

type ConnectedProps = { householdId: string } & Omit<
  ComponentProps<typeof OpenHousehold>,
  "getAccess" | "renewEveryMs" | "onServerChanged"
>;

function Connected({ householdId, ...props }: ConnectedProps) {
  const queries = useQueryClient();
  const [access] = useState(
    () => new HouseholdAccess({ householdId, accessTokens, servers: knownServers }),
  );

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

  function serverChanged(retry: () => void) {
    const { serverKey } = access;
    if (!serverKey) throw new Error("The cloud didn't say which computer it is");
    const trust = () => {
      access.trust(serverKey);
      retry();
    };
    return <ServerChanged serverKey={serverKey} onTrust={trust} footer={<SignOut />} />;
  }

  return (
    <OpenHousehold
      {...props}
      getAccess={getAccess}
      renewEveryMs={RENEW_EVERY_MS}
      onServerChanged={serverChanged}
    />
  );
}
