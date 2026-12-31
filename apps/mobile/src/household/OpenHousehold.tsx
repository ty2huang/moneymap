import { HouseholdAccess, RENEW_EVERY_MS } from "@moneymap/client/cloud/access";
import type { LinkedDevice } from "@moneymap/client/cloud/devices";
import type { HouseholdDetails } from "@moneymap/client/cloud/members";
import { howToApprove, moveText } from "@moneymap/client/cloud/moving";
import { blocksRecords, isServerOnline } from "@moneymap/client/cloud/serverStates";
import { HouseholdClient, type Refusal, type UnsavedCommit } from "@moneymap/client/data/client";
import type { Member } from "@moneymap/client/data/model";
import { lookupsOf } from "@moneymap/client/investments/lookups";
import {
  type HomeServer,
  type Household as HouseholdMessage,
  MoveState,
  type ServerMove,
  type User,
} from "@moneymap/contract/cloud";
import { type ReactNode, useState } from "react";
import { useStore } from "zustand";
import { BackupResult } from "../backups/BackupResult";
import { accessTokens, signOut } from "../cloud/api";
import { openHousehold } from "../cloud/chosenHousehold";
import { DevicesButton } from "../cloud/DevicesButton";
import { DevicesPage } from "../cloud/DevicesPage";
import { HouseholdPage } from "../cloud/HouseholdPage";
import { useHouseholdDetails } from "../cloud/householdDetails";
import { knownServers, tellNoKeychain } from "../cloud/knownServers";
import { isLate, Opening } from "../cloud/Opening";
import { PageOver } from "../cloud/PageOver";
import { ServerUpdate } from "../cloud/ServerUpdate";
import { lookAtDevices, lookAtMe, useLinked } from "../cloud/useDevices";
import { APP_VERSION } from "../device/build";
import { phone } from "../device/phone";
import { unsavedFile } from "../device/unsaved";
import { Button, ButtonRow } from "../ui/Button";
import { IsCovered } from "../ui/LightStatusBar";
import { Outside } from "../ui/Outside";
import { newBooks, newViews } from "./books";
import { LocalReviews } from "./Connection";
import { type Household, HouseholdContext, tellRefused, tellUnsaved } from "./household";
import { leave } from "./leave";
import { pageOnScreen } from "./page";
import { SecurityCode } from "./SecurityCode";
import { Unreachable } from "./Unreachable";
import { useRetryOnceUpdated } from "./useRetryOnceUpdated";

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
  let kept: UnsavedCommit[] = [];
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
    unsaved: {
      ...file,
      read() {
        kept = file.read();
        return kept;
      },
      onRefused: tellRefused,
    },
  });
  // The app ended before it could look up the exchanges of these trades.
  if (kept.length) {
    const stop = client.onLive(() => {
      stop();
      const edits = kept.flatMap((commit) =>
        commit.epoch && commit.epoch === client.epoch ? commit.edits : [],
      );
      const trades = edits.filter(({ kind }) => kind === "trade");
      if (trades.length) lookupsOf(client).finder.find(trades.map(({ id }) => id));
      kept = [];
    });
  }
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
  const isOpen = useStore(client.store, (s) => s.loaded && !s.refusal);
  const query = useHouseholdDetails(id, { isWatched: !isOpen });
  useRetryOnceUpdated(id, client);
  // Over the household and over what's there instead of it, so that it stays when one replaces the other.
  const [page, setPage] = useState<"household" | "devices" | null>(null);
  const closePage = () => setPage(null);
  const details = query.data;
  const me = details?.people.find((person) => person.userId === user.id);
  const opened: Household | null =
    isOpen && details && me
      ? {
          id,
          name,
          client,
          ...leaving,
          user,
          me,
          people: details.people,
          computer: details.household?.server?.label || "your home computer",
          others,
          books,
          views,
        }
      : null;
  return (
    <HouseholdContext value={opened}>
      <LocalReviews client={client} people={details?.people ?? []}>
        <IsCovered value={page !== null}>
          {!details || !me ? (
            <Opening isLate={isLate(query)} onSignOut={leaving.signOut} />
          ) : opened ? (
            <>
              {children}
              <BackupResult />
            </>
          ) : (
            <Closed
              id={id}
              name={name}
              details={details}
              me={me}
              client={client}
              access={access}
              footer={<Elsewhere others={others} onPage={setPage} {...leaving} />}
            />
          )}
        </IsCovered>
        {page && (
          <PageOver onBack={closePage}>
            {page === "devices" ? (
              <DevicesPage onBack={closePage} />
            ) : (
              <ManageHousehold id={id} client={client} onBack={closePage} />
            )}
          </PageOver>
        )}
      </LocalReviews>
    </HouseholdContext>
  );
}

interface ManageProps {
  id: string;
  client: HouseholdClient;
  onBack: () => void;
}

function ManageHousehold({ id, client, onBack }: ManageProps) {
  const unsaved = useStore(client.store, (s) => s.unsaved);
  return <HouseholdPage householdId={id} unsaved={unsaved} onBack={onBack} />;
}

interface ClosedProps {
  id: string;
  name: string;
  details: HouseholdDetails;
  me: Member;
  client: HouseholdClient;
  access: HouseholdAccess;
  footer: ReactNode;
}

// In place of the household while it can't be opened.
function Closed({ id, name, details, me, client, access, footer }: ClosedProps) {
  const refusal = useStore(client.store, (s) => s.refusal);
  const unsaved = useStore(client.store, (s) => s.unsaved);
  const isOutageLong = useStore(client.store, (s) => s.outage === "long");
  const { server, move } = details.household ?? {};
  const owners = me.role === "owner" ? null : ownersIn(details.people);
  const retry = () => client.retry();
  if (server && blocksRecords(server)) {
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
  const hasGoneOffline =
    refusal === "server-too-old" && server !== undefined && !isServerOnline(server);
  if (refusal && !hasGoneOffline) {
    return <Refused refusal={refusal} onRetry={retry} footer={footer} />;
  }
  return (
    <Finding
      name={name}
      server={server}
      move={move}
      owners={owners}
      unsaved={unsaved}
      isLate={isOutageLong || hasGoneOffline}
      onRetry={retry}
      footer={footer}
    />
  );
}

const ownersIn = (people: readonly Member[]) =>
  people
    .filter(({ role, hasLeft }) => role === "owner" && !hasLeft)
    .map(({ name }) => name)
    .join(" or ");

interface ElsewhereProps {
  others: readonly HouseholdMessage[];
  // Left out while the household's own page can't be shown.
  onPage?: (page: "household" | "devices") => void;
  signOut: () => void;
  switchTo: (id: string) => void;
}

// What someone can still do while the household can't be opened.
const Elsewhere = ({ others, onPage, signOut, switchTo }: ElsewhereProps) => (
  <>
    {others.map(({ id, name }) => (
      <ButtonRow key={id}>
        <Button label={`Open ${name}`} look="secondary" onPress={() => switchTo(id)} />
      </ButtonRow>
    ))}
    {onPage ? (
      <>
        <ButtonRow>
          <Button label="Manage household" look="ghost" onPress={() => onPage("household")} />
        </ButtonRow>
        <ButtonRow>
          <Button label="Your devices" look="ghost" onPress={() => onPage("devices")} />
        </ButtonRow>
      </>
    ) : (
      <DevicesButton />
    )}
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
    const isApprover = owners === null && move.state === MoveState.NOT_APPROVED;
    const text = isApprover
      ? howToApprove(move)
      : moveText(move, server?.label ?? "the old computer");
    return (
      <Outside
        icon="transfer"
        title={`${name} is moving to ${move.serverLabel}`}
        text={`${text}${kept}`}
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
