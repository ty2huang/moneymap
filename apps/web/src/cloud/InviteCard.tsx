import { useId, useState } from "react";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";
import { households } from "./api";
import { Card, type CardProps } from "./Card";
import { ROLE_MESSAGES, roleOf, useHouseholdChange } from "./householdDetails";
import { inviteLink } from "./invite";
import { RoleSelect } from "./RoleSelect";

async function copy(link: string) {
  try {
    await navigator.clipboard.writeText(link);
    toast("Copied the invite link.");
  } catch {
    toast("Your browser didn’t allow copying. Select the link and copy it yourself.", "error");
  }
}

export function InviteCard({ householdId, details: { inviteCode, suggestedRole } }: CardProps) {
  const roleId = useId();
  const { change, isSaving } = useHouseholdChange(householdId);
  const [isReplacing, setIsReplacing] = useState(false);
  const link = inviteLink(inviteCode);
  const makeLink = (done: string) =>
    change({ save: () => households.regenerateInviteCode({ householdId }), done });

  return (
    <Card
      title="Invite link"
      text="Send it to someone yourself. Opening it only lets them ask, and you decide."
    >
      {inviteCode ? (
        <div className="invite-link">
          <input
            className="input"
            aria-label="Invite link"
            readOnly
            value={link}
            onFocus={(e) => e.currentTarget.select()}
          />
          <button type="button" className="btn btn-primary" onClick={() => void copy(link)}>
            <Icon name="copy" size={16} /> Copy
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isSaving}
            onClick={() => setIsReplacing(true)}
          >
            Replace
          </button>
        </div>
      ) : (
        <button
          type="button"
          className="btn btn-primary"
          disabled={isSaving}
          onClick={() => makeLink("Your invite link is ready to share.")}
        >
          <Icon name="link" size={16} /> Create an invite link
        </button>
      )}
      <div className="invite-role">
        <label htmlFor={roleId}>Suggested role for new people</label>
        <RoleSelect
          id={roleId}
          withoutOwner
          value={roleOf(suggestedRole)}
          onChange={(role) =>
            change({
              save: () =>
                households.updateHousehold({ householdId, suggestedRole: ROLE_MESSAGES[role] }),
              done: "Saved the suggested role.",
            })
          }
        />
      </div>
      {isReplacing && (
        <Dialog
          title="Replace the invite link?"
          size="sm"
          submitLabel="Replace"
          onSubmit={() => {
            setIsReplacing(false);
            makeLink("The old link doesn’t work any more.");
          }}
          onClose={() => setIsReplacing(false)}
        >
          <p className="confirm-text">
            The link you shared before stops working. People who already asked can still be let in.
          </p>
        </Dialog>
      )}
    </Card>
  );
}
