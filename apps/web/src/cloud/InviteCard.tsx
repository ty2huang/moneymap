import { isSameKey } from "@moneymap/client/cloud/devices";
import type { Invite } from "@moneymap/client/cloud/invites";
import { ROLE_MESSAGES, roleOf } from "@moneymap/client/cloud/members";
import { useId, useState } from "react";
import { Icon } from "../ui/Icon";
import { households } from "./api";
import { Card, type CardProps } from "./Card";
import { useHouseholdChange } from "./householdDetails";
import { InviteField } from "./InviteField";
import { useNewInvite, useWhenInvitesWork } from "./invites";
import { RoleSelect, RolesHelp } from "./RoleSelect";

export function InviteCard({ householdId, details }: CardProps) {
  const { joinRequests, suggestedRole } = details;
  const roleId = useId();
  const { change } = useHouseholdChange(householdId);
  const [invite, setInvite] = useState<Invite | null>(null);
  const { create, isCreating } = useNewInvite(householdId, setInvite);
  const when = useWhenInvitesWork(details);
  // Nobody else can use it any more.
  if (invite && joinRequests.some(({ inviteKey }) => isSameKey(inviteKey, invite.key))) {
    setInvite(null);
  }

  return (
    <Card
      title="Invite people"
      text="Each link lets one person ask to join, and an owner lets them in."
    >
      <div className="card-body">
        {invite ? (
          <InviteField label="Invite link" invite={invite} />
        ) : (
          <button
            type="button"
            className="btn btn-primary"
            disabled={isCreating || !!when}
            onClick={create}
          >
            <Icon name="link" size={16} /> Create an invite link
          </button>
        )}
        {when && <p className="field-hint">You can {when}.</p>}
      </div>
      <div className="card-foot">
        <div className="join-role">
          <label htmlFor={roleId}>Suggested role</label>
          <RoleSelect
            id={roleId}
            withoutOwner
            value={roleOf(suggestedRole)}
            onChange={(role) =>
              change({
                save: () =>
                  households.updateHousehold({ householdId, suggestedRole: ROLE_MESSAGES[role] }),
                expect: (now) => ({ ...now, suggestedRole: ROLE_MESSAGES[role] }),
                done: `People who ask to join will be suggested as ${role === "editor" ? "Editors" : "Viewers"}`,
              })
            }
          />
          <RolesHelp />
        </div>
        {invite && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={isCreating || !!when}
            onClick={create}
          >
            <Icon name="plus" size={15} /> Create another link
          </button>
        )}
      </div>
    </Card>
  );
}
