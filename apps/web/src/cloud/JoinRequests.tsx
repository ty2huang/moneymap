import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Code, ConnectError } from "@connectrpc/connect";
import { ROLE_MESSAGES, roleOf } from "@moneymap/client/cloud/members";
import { ago } from "@moneymap/client/lib/dates";
import { firstName } from "@moneymap/client/lib/words";
import type { JoinRequest } from "@moneymap/contract/cloud";
import { useState } from "react";
import { Avatar } from "../app/Avatar";
import { ROLES } from "../app/Shell";
import { households } from "./api";
import { Card, type CardProps } from "./Card";
import { useHouseholdChange } from "./householdDetails";
import { letIn, useConnectedClient, useWhenInvitesWork } from "./invites";
import { aRole, RoleSelect, RolesHelp } from "./RoleSelect";

export function JoinRequests({ householdId, details }: CardProps) {
  const { joinRequests, members, suggestedRole } = details;
  const when = useWhenInvitesWork(details);
  const joining = joinRequests.filter(({ currentRole }) => !currentRole);
  const rejoining = joinRequests.filter(({ currentRole }) => currentRole);
  const hasLost = rejoining.some(({ user }) =>
    members.some((member) => member.user?.id === user?.id && member.lostDevices),
  );
  const only = rejoining.length === 1 && rejoining[0]?.user;
  const rows = (requests: JoinRequest[]) => (
    <ul className="member-list">
      {requests.map((request) => (
        <Waiting
          key={request.user?.id}
          householdId={householdId}
          when={when}
          request={request}
          suggested={roleOf(suggestedRole)}
        />
      ))}
    </ul>
  );
  return (
    <>
      {!!rejoining.length && (
        <Card
          title="Waiting to rejoin"
          count={rejoining.length}
          text={`${only ? `${firstName(only)} used the link you sent.` : "They used the links you sent."}${hasLost ? " The devices they used before stop working once you let them in." : ""}`}
        >
          {rows(rejoining)}
        </Card>
      )}
      {!!joining.length && (
        <Card
          title="Waiting to join"
          count={joining.length}
          text="They used an invite link. Check that it’s the email address you expect."
          help={<RolesHelp />}
        >
          {rows(joining)}
        </Card>
      )}
    </>
  );
}

interface WaitingProps {
  householdId: string;
  // As useWhenInvitesWork says.
  when: string | null;
  request: JoinRequest;
  suggested: ReturnType<typeof roleOf>;
}

function Waiting({ householdId, when, request, suggested }: WaitingProps) {
  const { user, askedAt, currentRole } = request;
  const { change, isSaving } = useHouseholdChange(householdId);
  const client = useConnectedClient();
  const [chosenRole, setChosenRole] = useState(suggested);
  if (!user) return null;
  const { id: userId, name, email } = user;
  const role = currentRole ? roleOf(currentRole) : chosenRole;
  const admit = async () => {
    if (!client) throw new Error("The household's computer can't be reached");
    // The computer would let in whoever sent it, also after the person said on another device that it wasn't them.
    const { joinRequests } = await households.getHousehold({ householdId });
    const latest = joinRequests.find((one) => one.user?.id === userId);
    if (latest) await letIn(client, latest);
    // Of someone whom the computer let back in already, it isn't listed. If it's gone instead, the cloud says so.
    else if (!currentRole) throw new ConnectError("the request was withdrawn", Code.NotFound);
    const { signature } = latest ?? request;
    await households.admitMember({ householdId, userId, role: ROLE_MESSAGES[role], signature });
  };
  return (
    <li className="member-row request-row">
      <Avatar person={{ userId, name, role }} size={36} />
      <div className="member-info">
        <div className="member-name">
          <span className="name-text">{name}</span>
          {!!currentRole && <span className="badge">{ROLES[role]}</span>}
        </div>
        <div className="member-email">
          {email}
          {askedAt && ` · asked ${ago(timestampDate(askedAt))}`}
        </div>
        {when && <div className="member-email late">You can let them in {when}.</div>}
      </div>
      <div className="request-actions">
        {!currentRole && (
          <RoleSelect label={`Role for ${name}`} value={role} onChange={setChosenRole} />
        )}
        <button
          type="button"
          className="btn btn-primary btn-sm"
          aria-label={currentRole ? `Let ${name} back in` : `Admit ${name}`}
          disabled={isSaving || !!when}
          onClick={() =>
            change({
              save: admit,
              problems: {
                [Code.NotFound]: currentRole
                  ? `${name}’s request was answered or taken back already.`
                  : `${name} isn’t asking to join any more.`,
              },
              done: currentRole ? (
                <>
                  <strong>{name}</strong> is back in
                </>
              ) : (
                <>
                  <strong>{name}</strong> joined as {aRole(role)}
                </>
              ),
            })
          }
        >
          {currentRole ? "Let back in" : "Admit"}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label={`Decline ${name}`}
          disabled={isSaving}
          onClick={() =>
            change({
              save: () => households.declineJoinRequest({ householdId, userId }),
              done: (
                <>
                  Declined <strong>{name}</strong>. They’d need a new link to ask again.
                </>
              ),
            })
          }
        >
          Decline
        </button>
      </div>
    </li>
  );
}
