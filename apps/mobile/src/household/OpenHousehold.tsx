import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Code } from "@connectrpc/connect";
import { HouseholdAccess, RENEW_EVERY_MS } from "@moneymap/client/cloud/access";
import { codeOf, kept } from "@moneymap/client/cloud/calls";
import type { LinkedDevice } from "@moneymap/client/cloud/devices";
import { withPeople } from "@moneymap/client/cloud/members";
import { isServerOnline } from "@moneymap/client/cloud/serverStates";
import { HouseholdClient, type Refusal } from "@moneymap/client/data/client";
import type { Member } from "@moneymap/client/data/model";
import { ago } from "@moneymap/client/lib/dates";
import type { HomeServer, Household as HouseholdMessage, User } from "@moneymap/contract/cloud";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { useStore } from "zustand";
import { createStore } from "zustand/vanilla";
import { accessTokens, households, signOut } from "../cloud/api";
import { openHousehold } from "../cloud/chosenHousehold";
import { DevicesButton } from "../cloud/DevicesButton";
import { knownServers, tellNoKeychain } from "../cloud/knownServers";
import { isLate, Opening } from "../cloud/Opening";
import { lookAtDevices, lookAtMe, useLinked } from "../cloud/useDevices";
import { APP_VERSION } from "../device/build";
import { phone } from "../device/phone";
import { unsavedFile } from "../device/unsaved";
import { transactionBook } from "../transactions/book";
import { type View, wholeView } from "../transactions/view";
import { Button, ButtonRow } from "../ui/Button";
import { Outside } from "../ui/Outside";
import { type Household, HouseholdContext, tellRefused, tellUnsaved } from "./household";
import { leave } from "./leave";
import { pageOnScreen } from "./page";
import { SecurityCode } from "./SecurityCode";

interface Props {
  household: HouseholdMessage;
  others: readonly HouseholdMessage[];
  user: User;
  children: ReactNode;
}

function useDetails(householdId: string) {
  return useQuery({
    queryKey: ["household", householdId],
    async queryFn({ signal }) {
      try {
        return withPeople(await households.getHousehold({ householdId }, { signal }));
      } catch (error) {
        // Signed out, removed or replaced by another identity since the app opened, so it has to look again at who's here.
        if ([Code.Unauthenticated, Code.NotFound, Code.PermissionDenied].includes(codeOf(error))) {
          void lookAtMe();
        }
        throw error;
      }
    },
    ...kept,
  });
}

function connect(
  userId: string,
  device: LinkedDevice,
  { id: householdId, name }: HouseholdMessage,
) {
  const access = new HouseholdAccess({ householdId, device, accessTokens, servers: knownServers });
  const file = unsavedFile(userId, householdId, tellUnsaved);
  const client = new HouseholdClient({
    device: phone,
    getAccess: access.get,
    onRefusal(refusal) {
      if (refusal === "unknown-device") void lookAtDevices(userId);
      if (["no-access", "unknown-device", "signed-out"].includes(refusal)) void lookAtMe();
    },
    renewEveryMs: RENEW_EVERY_MS,
    appVersion: APP_VERSION,
    page: pageOnScreen,
    unsaved: { ...file, onRefused: tellRefused },
  });
  const unsaved = () => ({ count: client.store.getState().unsaved, atRisk: file.atRisk() });
  const leaving = {
    signOut: () => leave(unsaved(), name, "Sign out", signOut),
    switchTo: (id: string) => leave(unsaved(), name, "Switch", () => openHousehold(id)),
  };
  return { access, client, leaving };
}

// Null if this phone can't read the person's unsaved edits for now.
function tryConnect(userId: string, device: LinkedDevice, household: HouseholdMessage) {
  try {
    return connect(userId, device, household);
  } catch (error) {
    console.error("Couldn't read unsaved edits", error);
    return null;
  }
}

// Give it a key that changes with the household, because it keeps the first one's connection.
export function OpenHousehold(props: Props) {
  const { household, others, user } = props;
  const { linked } = useLinked();
  const [connected, setConnected] = useState(() => tryConnect(user.id, linked, household));
  if (connected) return <Connected {...props} connected={connected} />;
  return (
    <Outside
      icon="alert"
      isOff
      title="Can’t read your unsaved changes"
      text={`This phone may have changes that ${household.name} doesn’t have yet, but it can’t read them right now. Try again, or restart your phone.`}
      footer={<Elsewhere others={others} signOut={signOut} switchTo={openHousehold} />}
    >
      <ButtonRow>
        <Button
          label="Try again"
          onPress={() => setConnected(tryConnect(user.id, linked, household))}
        />
      </ButtonRow>
    </Outside>
  );
}

interface ConnectedProps extends Props {
  connected: ReturnType<typeof connect>;
}

function Connected({ household, others, user, children, connected }: ConnectedProps) {
  const { id, name } = household;
  const { access, client, leaving } = connected;
  const [book] = useState(() => transactionBook(user.id));
  const [view] = useState(() => createStore<View>(() => wholeView));
  const query = useDetails(id);
  const details = query.data;
  const isLoaded = useStore(client.store, (s) => s.loaded);
  const refusal = useStore(client.store, (s) => s.refusal);
  const unsaved = useStore(client.store, (s) => s.unsaved);
  const isOutageLong = useStore(client.store, (s) => s.outage === "long");
  const me = details?.people.find((person) => person.userId === user.id);
  if (!details || !me) return <Opening isLate={isLate(query)} onSignOut={leaving.signOut} />;

  const footer = <Elsewhere others={others} {...leaving} />;
  const retry = () => client.retry();
  const server = details.household?.server;
  if (refusal === "server-changed" && access.serverKey) {
    const { serverKey } = access;
    return (
      <ServerChanged
        serverKey={serverKey}
        onTrust={() => {
          try {
            access.trust(serverKey);
            retry();
          } catch (error) {
            console.error("Couldn't remember the computer", error);
            tellNoKeychain();
          }
        }}
        footer={footer}
      />
    );
  }
  if (refusal) return <Refused refusal={refusal} onRetry={retry} footer={footer} />;
  if (!isLoaded) {
    return (
      <Finding
        name={name}
        server={server}
        owners={me.role === "owner" ? null : ownersIn(details.people)}
        unsaved={unsaved}
        isLate={isOutageLong}
        footer={footer}
      />
    );
  }
  const opened: Household = {
    id,
    name,
    client,
    ...leaving,
    user,
    me,
    people: details.people,
    others,
    book,
    view,
  };
  return <HouseholdContext value={opened}>{children}</HouseholdContext>;
}

const ownersIn = (people: readonly Member[]) =>
  people
    .filter(({ role, hasLeft }) => role === "owner" && !hasLeft)
    .map(({ name }) => name)
    .join(" or ");

interface ElsewhereProps {
  others: readonly HouseholdMessage[];
  signOut: () => void;
  switchTo: (id: string) => void;
}

// What someone can still do while the household can't be opened.
const Elsewhere = ({ others, signOut, switchTo }: ElsewhereProps) => (
  <>
    {others.map(({ id, name }) => (
      <ButtonRow key={id}>
        <Button label={`Open ${name}`} look="secondary" onPress={() => switchTo(id)} />
      </ButtonRow>
    ))}
    <DevicesButton />
    <ButtonRow>
      <Button label="Sign out" look="ghost" onPress={signOut} />
    </ButtonRow>
  </>
);

interface FindingProps {
  name: string;
  server: HomeServer | undefined;
  // Null for an owner.
  owners: string | null;
  // How many of this person's edits it doesn't have yet.
  unsaved: number;
  isLate: boolean;
  footer: ReactNode;
}

function Finding({ name, server, owners, unsaved, isLate, footer }: FindingProps) {
  const changes = unsaved === 1 ? "change is" : `${unsaved} changes are`;
  const kept = unsaved ? ` Your last ${changes} safe on this phone.` : "";
  if (!isLate) {
    return <Outside icon="server" title={`Opening ${name}…`} text={kept.trim()} footer={footer} />;
  }
  const computer = server?.label || "its computer";
  if (server && isServerOnline(server)) {
    return (
      <Outside
        icon="server"
        isOff
        title={`Can’t reach ${name}’s server`}
        text={`${computer} is online, but this phone can’t connect to it. Try another network, or give it a few minutes if it was just turned on.${kept}`}
        footer={footer}
      />
    );
  }
  const lastSeen =
    server?.lastSeenAt && `, last heard from ${ago(timestampDate(server.lastSeenAt))}`;
  const askFor = owners ? `Ask ${owners} to check` : "Check";
  return (
    <Outside
      icon="server"
      isOff
      title={`${name}’s server is offline`}
      text={`Its records are kept on ${computer}${lastSeen ?? ""}. ${askFor} that it’s on and connected to the internet. This page opens as soon as it’s back.${kept}`}
      footer={footer}
    />
  );
}

const REFUSALS: Record<Refusal, [title: string, text: string]> = {
  "no-access": ["You don’t have access", "Ask an owner of the household to add you."],
  "bad-token": ["Your home server didn’t recognize you", "Sign out, then sign in again."],
  "signed-out": ["You’re signed out", "Sign out, then sign in again."],
  "server-too-old": ["Your home server needs an update", "Update MoneyMap Server, then try again."],
  "server-changed": ["Your records are on another computer", "Try again to connect to it."],
  "unknown-device": [
    "The household doesn’t know this phone",
    "Ask one of its owners for a new invite link.",
  ],
  "app-too-old": ["There’s a newer MoneyMap", "Update this app, then try again."],
};

interface RefusedProps {
  refusal: Refusal;
  onRetry: () => void;
  footer: ReactNode;
}

function Refused({ refusal, onRetry, footer }: RefusedProps) {
  const [title, text] = REFUSALS[refusal];
  return (
    <Outside icon="server" isOff title={title} text={text} footer={footer}>
      <ButtonRow>
        <Button label="Try again" onPress={onRetry} />
      </ButtonRow>
    </Outside>
  );
}

interface ServerChangedProps {
  serverKey: Uint8Array;
  onTrust: () => void;
  footer: ReactNode;
}

const ServerChanged = ({ serverKey, onTrust, footer }: ServerChangedProps) => (
  <Outside
    icon="shield"
    title="Your household’s records are on another computer"
    text="That’s expected if an owner just moved MoneyMap, or installed it again. If you didn’t know about it, ask them before you go on. To be sure, open MoneyMap Server on that computer and find its security code. It should be this one:"
    footer={footer}
  >
    <SecurityCode serverKey={serverKey} />
    <ButtonRow>
      <Button label="It’s the right computer" onPress={onTrust} />
    </ButtonRow>
  </Outside>
);
