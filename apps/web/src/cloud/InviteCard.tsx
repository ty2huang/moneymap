import { spacedCode } from "@moneymap/client/cloud/inviteCode";
import { ROLE_MESSAGES, roleOf } from "@moneymap/client/cloud/members";
import { useId, useState } from "react";
import { Dialog, Field } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";
import { households } from "./api";
import { Card, type CardProps } from "./Card";
import { useHouseholdChange } from "./householdDetails";
import { inviteLink } from "./invite";
import { RoleSelect, RolesHelp } from "./RoleSelect";

async function copy(what: "code" | "link", text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast(`Invite ${what} copied`);
  } catch {
    toast(`Your browser didn’t allow copying. Select the ${what} and copy it yourself.`, "error");
  }
}

export function InviteCard({ householdId, details: { inviteCode, suggestedRole } }: CardProps) {
  const roleId = useId();
  const { change, isSaving } = useHouseholdChange(householdId);
  const [isReplacing, setIsReplacing] = useState(false);
  const makeCode = (done: string) =>
    change({ save: () => households.regenerateInviteCode({ householdId }), done });

  return (
    <Card
      title="Invite people"
      text="Share the code or link. Anyone who has it can ask to join, and an owner lets them in."
    >
      {inviteCode ? (
        <div className="card-body invite-share">
          <Copyable
            what="code"
            label="Invite code"
            className="input-code code-field"
            value={spacedCode(inviteCode)}
          />
          <Copyable what="link" label="Invite link" value={inviteLink(inviteCode)} />
        </div>
      ) : (
        <div className="card-body">
          <button
            type="button"
            className="btn btn-primary"
            disabled={isSaving}
            onClick={() => makeCode("Your invite code is ready to share")}
          >
            <Icon name="key" size={16} /> Create an invite code
          </button>
        </div>
      )}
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
        {inviteCode && (
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={isSaving}
            onClick={() => setIsReplacing(true)}
          >
            <Icon name="refresh" size={15} /> Generate a new code
          </button>
        )}
      </div>
      {isReplacing && (
        <Dialog
          title="Generate a new invite code?"
          size="sm"
          submitLabel="Generate new code"
          onSubmit={() => {
            setIsReplacing(false);
            makeCode("The old code and link don’t work any more");
          }}
          onClose={() => setIsReplacing(false)}
        >
          <p className="confirm-text">
            The current code <code>{spacedCode(inviteCode)}</code> and its link will stop working.
            Members keep their access, and anyone waiting to join can still be let in.
          </p>
        </Dialog>
      )}
    </Card>
  );
}

interface CopyableProps {
  what: "code" | "link";
  label: string;
  className?: string;
  value: string;
}

const Copyable = ({ what, label, className = "", value }: CopyableProps) => (
  <Field label={label}>
    {(field) => (
      <div className="input-group">
        <input
          {...field}
          className={`input ${className}`}
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button
          type="button"
          className="btn btn-secondary"
          aria-label={`Copy the invite ${what}`}
          onClick={() => void copy(what, value)}
        >
          <Icon name="copy" size={15} /> Copy
        </button>
      </div>
    )}
  </Field>
);
