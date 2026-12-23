import { timestampDate } from "@bufbuild/protobuf/wkt";
import type { JoinRequest } from "@moneymap/contract/cloud";
import { useState } from "react";
import { Avatar } from "../app/Avatar";
import { ago } from "../lib/dates";
import { households } from "./api";
import { Card, type CardProps } from "./Card";
import { ROLE_MESSAGES, roleOf, useHouseholdChange } from "./householdDetails";
import { RoleSelect } from "./RoleSelect";

export function JoinRequests({ householdId, details }: CardProps) {
  if (!details.joinRequests.length) return null;
  return (
    <Card
      title="Asking to join"
      text="Only let in people you know. Check that it’s the email address you expect."
    >
      <ul className="people-list">
        {details.joinRequests.map((request) => (
          <Asking
            key={request.user?.id}
            householdId={householdId}
            request={request}
            suggested={roleOf(details.suggestedRole)}
          />
        ))}
      </ul>
    </Card>
  );
}

interface AskingProps {
  householdId: string;
  request: JoinRequest;
  suggested: ReturnType<typeof roleOf>;
}

function Asking({ householdId, request: { user, askedAt }, suggested }: AskingProps) {
  const { change, isSaving } = useHouseholdChange(householdId);
  const [role, setRole] = useState(suggested);
  if (!user) return null;
  const { id: userId, name, email } = user;
  return (
    <li className="person">
      <Avatar person={{ userId, name, role }} size={36} />
      <div className="person-text">
        <strong>{name}</strong>
        <span>
          {email}
          {askedAt && `, ${ago(timestampDate(askedAt))}`}
        </span>
      </div>
      <div className="person-actions">
        <RoleSelect label={`Role for ${name}`} value={role} onChange={setRole} />
        <button
          type="button"
          className="btn btn-primary btn-sm"
          aria-label={`Let ${name} in`}
          disabled={isSaving}
          onClick={() =>
            change({
              save: () =>
                households.admitMember({ householdId, userId, role: ROLE_MESSAGES[role] }),
              done: `${name} is now in the household.`,
            })
          }
        >
          Let in
        </button>
        <button
          type="button"
          className="btn btn-secondary btn-sm"
          aria-label={`Decline ${name}`}
          disabled={isSaving}
          onClick={() =>
            change({ save: () => households.declineJoinRequest({ householdId, userId }) })
          }
        >
          Decline
        </button>
      </div>
    </li>
  );
}
