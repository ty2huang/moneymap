import type { Invite } from "@moneymap/client/cloud/invites";
import { Field } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";

async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast("Invite link copied");
  } catch {
    toast("Your browser didn’t allow copying. Select the link and copy it yourself.", "error");
  }
}

export const InviteField = ({ label, invite }: { label: string; invite: Invite }) => (
  <Field label={label} hint={`Works once, until ${invite.lastDay}.`}>
    {(field) => (
      <div className="input-group">
        <input
          {...field}
          className="input"
          readOnly
          value={invite.link}
          onFocus={(e) => e.currentTarget.select()}
        />
        <button
          type="button"
          className="btn btn-secondary"
          aria-label="Copy the invite link"
          onClick={() => void copy(invite.link)}
        >
          <Icon name="copy" size={15} /> Copy
        </button>
      </div>
    )}
  </Field>
);
