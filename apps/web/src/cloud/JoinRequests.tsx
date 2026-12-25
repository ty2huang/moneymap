import { timestampDate } from "@bufbuild/protobuf/wkt";
import { ROLE_MESSAGES, roleOf } from "@moneymap/client/cloud/members";
import { ago } from "@moneymap/client/lib/dates";
import type { JoinRequest } from "@moneymap/contract/cloud";
import { useState } from "react";
import { Avatar } from "../app/Avatar";
import { households } from "./api";
import { Card, type CardProps } from "./Card";
import { useHouseholdChange } from "./householdDetails";
import { aRole, RoleSelect, RolesHelp } from "./RoleSelect";

export function JoinRequests({ householdId, details }: CardProps) {
  const { joinRequests, suggestedRole } = details;
  if (!joinRequests.length) return null;
  return (
    <Card
      title="Waiting to join"
      count={joinRequests.length}
      text="They used the invite code or link. Check that it’s the email address you expect."
      help={<RolesHelp />}
    >
      <ul className="member-list">
        {joinRequests.map((request) => (
          <Waiting
            key={request.user?.id}
            householdId={householdId}
            request={request}
            suggested={roleOf(suggestedRole)}
          />
        ))}
      </ul>
    </Card>
  );
}

interface WaitingProps {
  householdId: string;
  request: JoinRequest;
  suggested: ReturnType<typeof roleOf>;
}

function Waiting({ householdId, request: { user, askedAt }, suggested }: WaitingProps) {
  const { change, isSaving } = useHouseholdChange(householdId);
  const [role, setRole] = useState(suggested);
  if (!user) return null;
  const { id: userId, name, email } = user;
  return (
    <li className="member-row request-row">
      <Avatar person={{ userId, name, role }} size={36} />
      <div className="member-info">
        <div className="member-name">
          <span className="name-text">{name}</span>
        </div>
        <div className="member-email">
          {email}
          {askedAt && ` · asked ${ago(timestampDate(askedAt))}`}
        </div>
      </div>
      <div className="request-actions">
        <RoleSelect label={`Role for ${name}`} value={role} onChange={setRole} />
        <button
          type="button"
          className="btn btn-primary btn-sm"
          aria-label={`Admit ${name}`}
          disabled={isSaving}
          onClick={() =>
            change({
              save: () =>
                households.admitMember({ householdId, userId, role: ROLE_MESSAGES[role] }),
              done: (
                <>
                  <strong>{name}</strong> joined as {aRole(role)}
                </>
              ),
            })
          }
        >
          Admit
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
                  Declined <strong>{name}</strong>. They can ask again with the invite code.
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
