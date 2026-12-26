import { HouseholdAccess, RENEW_EVERY_MS } from "@moneymap/client/cloud/access";
import type { LinkedDevice } from "@moneymap/client/cloud/devices";
import { moveText } from "@moneymap/client/cloud/moving";
import { HouseholdClient, type Refusal } from "@moneymap/client/data/client";
import type { Member } from "@moneymap/client/data/model";
import type {
  HomeServer,
  Household as HouseholdMessage,
  ServerMove,
  User,
} from "@moneymap/contract/cloud";
import { type ReactNode, useState } from "react";
import { useStore } from "zustand";
import { BackupResult } from "../backups/BackupResult";
import { accessTokens, signOut } from "../cloud/api";
import { openHousehold } from "../cloud/chosenHousehold";
import { DevicesButton } from "../cloud/DevicesButton";
import { HouseholdButton } from "../cloud/HouseholdButton";
import { useHouseholdDetails } from "../cloud/householdDetails";
import { knownServers, tellNoKeychain } from "../cloud/knownServers";
import { isLate, Opening } from "../cloud/Opening";
import { blocksRecords, ServerUpdate } from "../cloud/ServerUpdate";
import { lookAtDevices, lookAtMe, useLinked } from "../cloud/useDevices";
import { APP_VERSION } from "../device/build";
import { phone } from "../device/phone";
import { unsavedFile } from "../device/unsaved";
import { Button, ButtonRow } from "../ui/Button";
import { Outside } from "../ui/Outside";
import { newBooks, newViews } from "./books";
import { type Household, HouseholdContext, tellRefused, tellUnsaved } from "./household";
import { leave } from "./leave";
import { pageOnScreen } from "./page";
import { SecurityCode } from "./SecurityCode";
import { Unreachable } from "./Unreachable";

interface Props {
  household: HouseholdMessage;
  others: readonly HouseholdMessage[];
  user: User;
  children: ReactNode;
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
  const [books] = useState(() => newBooks(user.id));
  const [views] = useState(newViews);
  const query = useHouseholdDetails(id);
  const details = query.data;
  const isLoaded = useStore(client.store, (s) => s.loaded);
  const refusal = useStore(client.store, (s) => s.refusal);
  const unsaved = useStore(client.store, (s) => s.unsaved);
  const isOutageLong = useStore(client.store, (s) => s.outage === "long");
  const me = details?.people.find((person) => person.userId === user.id);
  if (!details || !me) return <Opening isLate={isLate(query)} onSignOut={leaving.signOut} />;

  const footer = (
    <Elsewhere
      others={others}
      manage={<HouseholdButton householdId={id} unsaved={unsaved} />}
      {...leaving}
    />
  );
  const retry = () => client.retry();
  const { server, move } = details.household ?? {};
  const owners = me.role === "owner" ? null : ownersIn(details.people);
  if (server && (!isLoaded || refusal) && blocksRecords(server)) {
    return (
      <ServerUpdate
        householdId={id}
        name={name}
        server={server}
        move={move}
        owners={owners}
        onRetry={retry}
        footer={footer}
      />
    );
  }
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
        move={move}
        owners={owners}
        unsaved={unsaved}
        isLate={isOutageLong}
        onRetry={retry}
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
    computer: server?.label || "your home computer",
    others,
    books,
    views,
  };
  return (
    <HouseholdContext value={opened}>
      {children}
      <BackupResult />
    </HouseholdContext>
  );
}

const ownersIn = (people: readonly Member[]) =>
  people
    .filter(({ role, hasLeft }) => role === "owner" && !hasLeft)
    .map(({ name }) => name)
    .join(" or ");

interface ElsewhereProps {
  others: readonly HouseholdMessage[];
  // A button for the household's own page.
  manage?: ReactNode;
  signOut: () => void;
  switchTo: (id: string) => void;
}

// What someone can still do while the household can't be opened.
const Elsewhere = ({ others, manage, signOut, switchTo }: ElsewhereProps) => (
  <>
    {others.map(({ id, name }) => (
      <ButtonRow key={id}>
        <Button label={`Open ${name}`} look="secondary" onPress={() => switchTo(id)} />
      </ButtonRow>
    ))}
    {manage}
    <DevicesButton />
    <ButtonRow>
      <Button label="Sign out" look="ghost" onPress={signOut} />
    </ButtonRow>
  </>
);

interface FindingProps {
  name: string;
  server: HomeServer | undefined;
  move: ServerMove | undefined;
  // Null for an owner.
  owners: string | null;
  // How many of this person's edits it doesn't have yet.
  unsaved: number;
  isLate: boolean;
  onRetry: () => void;
  footer: ReactNode;
}

function Finding(props: FindingProps) {
  const { name, server, move, owners, unsaved, isLate, onRetry, footer } = props;
  const changes = unsaved === 1 ? "change is" : `${unsaved} changes are`;
  const kept = unsaved ? ` Your last ${changes} safe on this phone.` : "";
  if (move) {
    return (
      <Outside
        icon="transfer"
        title={`${name} is moving to ${move.serverLabel}`}
        text={`${moveText(move, server?.label ?? "the old computer")}${kept}`}
        footer={footer}
      />
    );
  }
  if (!isLate) {
    return <Outside icon="server" title={`Opening ${name}…`} text={kept.trim()} footer={footer} />;
  }
  return (
    <Unreachable
      name={name}
      server={server}
      owners={owners}
      kept={kept}
      onRetry={onRetry}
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
