import { ROLES } from "@moneymap/client/cloud/roles";
import type { HouseholdClient } from "@moneymap/client/data/client";
import type { Member } from "@moneymap/client/data/model";
import { useQuery } from "@tanstack/react-query";
import { type ReactNode, useState } from "react";
import { fetchPeople, localToken, rememberedPersonId, rememberPerson } from "../data/people";
import { Toasts, toast } from "../ui/toast";
import { Avatar } from "./Avatar";
import { Finding, OpenHousehold, Outside } from "./OpenHousehold";

const RETRY_MS = 2000;
// About a minute, because a computer that was just turned on takes a while to start its server.
const PATIENT_RETRIES = 30;

// For a home server in its local mode, which lets people pick who they are instead of signing in.
export function LocalApp() {
  const people = useQuery({
    queryKey: ["people"],
    queryFn: ({ signal }) => fetchPeople(signal),
    retry: true,
    retryDelay: RETRY_MS,
    networkMode: "always",
    staleTime: Number.POSITIVE_INFINITY,
  });
  const [chosenId, setChosenId] = useState(rememberedPersonId);
  const only = people.data?.length === 1 ? people.data[0] : undefined;
  const me = people.data?.find((p) => p.userId === chosenId) ?? only;

  function choose(person: Member) {
    rememberPerson(person);
    setChosenId(person.userId);
  }

  let page: ReactNode;
  if (!people.data) page = <Finding isLate={people.failureCount >= PATIENT_RETRIES} />;
  else if (!me) page = <WhoAreYou people={people.data} onChoose={choose} />;
  else page = <OpenLocal key={me.userId} me={me} people={people.data} onSwitch={choose} />;
  return (
    <>
      {page}
      <Toasts />
    </>
  );
}

function OpenLocal(props: { me: Member; people: Member[]; onSwitch: (p: Member) => void }) {
  const { me, people, onSwitch } = props;

  function getAccess() {
    const url = new URL("/ws", window.location.href);
    url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
    return { url: url.href, token: localToken(me), serverKey: null };
  }
  function switchTo(person: Member, client: HouseholdClient) {
    if (person === me) return;
    if (client.store.getState().unsaved) {
      toast("You can switch once your changes are saved or reviewed.", "info");
    } else onSwitch(person);
  }

  return (
    <OpenHousehold
      me={me}
      people={people}
      getAccess={getAccess}
      userMenu={(client) => ({
        detail: ROLES[me.role],
        label: "Who’s using MoneyMap",
        header: "Use MoneyMap as",
        entries: people.map((person) => ({
          label: person.name,
          meta: ROLES[person.role],
          isActive: person.userId === me.userId,
          onAction: () => switchTo(person, client),
        })),
      })}
    />
  );
}

function WhoAreYou({ people, onChoose }: { people: Member[]; onChoose: (p: Member) => void }) {
  return (
    <Outside>
      <h2>Who’s using MoneyMap?</h2>
      <p>This browser will remember. You can switch in the corner of the sidebar.</p>
      <ul className="people">
        {people.map((person) => (
          <li key={person.userId}>
            <button type="button" className="user-btn" onClick={() => onChoose(person)}>
              <Avatar person={person} />
              <span className="user-name">{person.name}</span>
            </button>
          </li>
        ))}
      </ul>
    </Outside>
  );
}
