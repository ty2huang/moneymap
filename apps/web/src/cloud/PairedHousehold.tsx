import { timestampDate } from "@bufbuild/protobuf/wkt";
import { HouseholdAccess, RENEW_EVERY_MS } from "@moneymap/client/cloud/access";
import { PATIENT_RETRIES } from "@moneymap/client/cloud/calls";
import { keyId } from "@moneymap/client/cloud/devices";
import { roleOf } from "@moneymap/client/cloud/members";
import { ROLES } from "@moneymap/client/cloud/roles";
import { isServerOnline, issueOf, needsUpdate } from "@moneymap/client/cloud/serverStates";
import type { HouseholdClient, Refusal } from "@moneymap/client/data/client";
import { type Household, ServerState, type User } from "@moneymap/contract/cloud";
import { useQueryClient } from "@tanstack/react-query";
import { type ComponentProps, useState } from "react";
import { OpenHousehold } from "../app/OpenHousehold";
import type { Switcher } from "../app/Shell";
import type { MenuEntry } from "../ui/Menu";
import { accessTokens } from "./api";
import { CreateHouseholdDialog } from "./CreateHousehold";
import { DevicesPage } from "./DevicesPage";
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
import { useLinked, useLookAtDevices } from "./useDevices";

interface Props {
  household: Household;
  // All that the person can open, this one included.
  households: Household[];
  // The ones whose computers don't know this device.
  lockedOut: Household[];
  user: User;
  // The ones the person asked to join.
  waitingFor: Household[];
  onOpen: (householdId: string) => void;
  onInvite: (secret: string) => void;
  onLockedOut: () => void;
}

const switcherButton = () => document.querySelector<HTMLElement>(".hh-switcher");

export function PairedHousehold(props: Props) {
  const { household, households, lockedOut, user, waitingFor, onOpen, onInvite, onLockedOut } =
    props;
  const householdId = household.id;
  const queries = useQueryClient();
  const { linked } = useLinked();
  // These pages are also here for when the household's computer can't be reached.
  const [page, setPage] = useState<"household" | "devices" | null>(null);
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
  if (page) {
    return (
      <OnboardLayout user={user} isPage>
        <BackButton onClick={() => setPage(null)} />
        {page === "devices" ? <DevicesPage /> : householdPage}
      </OnboardLayout>
    );
  }

  const switcher: Switcher = {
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
            if (!isOpen) onceSaved("switch", () => onOpen(one.id));
          },
        };
      }),
      ...lockedOut
        .filter(({ id }) => !waitingFor.some((asked) => asked.id === id))
        .map((one) => ({
          id: one.id,
          label: one.name,
          meta: <span className="state is-off">Get back in</span>,
          onAction: () => onceSaved("switch", onLockedOut),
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
        onAction: () => onceSaved("do that", () => setOpen("create")),
      },
      {
        label: "Join with a link",
        icon: "link",
        onAction: () => onceSaved("do that", () => setOpen("join")),
      },
    ],
  };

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
        onAction: () => onceSaved("sign out", () => void leave()),
      },
    ];
  }

  return (
    <>
      <Connected
        key={keyId(linked.key.publicKey)}
        householdId={householdId}
        me={me}
        people={details.people}
        name={household.name}
        switcher={switcher}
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
            onManage={() => setPage("household")}
            onDevices={() => setPage("devices")}
          />
        }
        serverUpdate={serverUpdate}
        householdPage={{
          content: householdPage,
          waiting: details.joinRequests.length,
        }}
        devicesPage={<DevicesPage />}
        userMenu={(client) => ({
          waitingDevices: linked.approvals.length,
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
        <CreateHouseholdDialog onCreated={onOpen} onClose={close} returnFocus={switcherButton} />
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
  "getAccess" | "onRefusal" | "renewEveryMs" | "onServerChanged"
>;

function Connected({ householdId, ...props }: ConnectedProps) {
  const queries = useQueryClient();
  const { user, linked } = useLinked();
  const lookAtDevices = useLookAtDevices(user.id);
  const [access] = useState(
    () => new HouseholdAccess({ householdId, device: linked, accessTokens, servers: knownServers }),
  );

  function lookAgain(refusal: Refusal) {
    if (refusal === "unknown-device") void lookAtDevices();
    if (["no-access", "unknown-device", "signed-out"].includes(refusal)) {
      void queries.invalidateQueries({ queryKey: ["me"] });
    }
  }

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
      getAccess={access.get}
      onRefusal={lookAgain}
      renewEveryMs={RENEW_EVERY_MS}
      onServerChanged={serverChanged}
    />
  );
}
