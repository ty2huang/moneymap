import { inviteCodeIn } from "@moneymap/client/cloud/inviteCode";
import { type SubmitEvent, useState } from "react";
import { Dialog, Field } from "../ui/Dialog";

type OnInvite = (code: string) => void;

function useTypedInvite(onInvite: OnInvite) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();
  return {
    typed,
    error,
    type(text: string) {
      setTyped(text);
      setError(undefined);
    },
    submit() {
      const code = inviteCodeIn(typed);
      if (code) onInvite(code);
      else setError("Enter the 8-character code, or paste the whole link.");
    },
  };
}

const InviteField = ({ invite }: { invite: ReturnType<typeof useTypedInvite> }) => (
  <Field label="Invite code or link" error={invite.error}>
    {(field) => (
      <input
        {...field}
        className="input"
        autoComplete="off"
        spellCheck={false}
        placeholder="XXXX-XXXX"
        value={invite.typed}
        onChange={(e) => invite.type(e.target.value)}
      />
    )}
  </Field>
);

export function JoinHousehold({ onInvite }: { onInvite: OnInvite }) {
  const invite = useTypedInvite(onInvite);
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    invite.submit();
  };
  return (
    <form className="form-stack" noValidate onSubmit={submit}>
      <InviteField invite={invite} />
      <button type="submit" className="btn btn-secondary btn-block">
        Continue
      </button>
    </form>
  );
}

interface DialogProps {
  onInvite: OnInvite;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export function JoinHouseholdDialog({ onInvite, onClose, returnFocus }: DialogProps) {
  const invite = useTypedInvite(onInvite);
  return (
    <Dialog
      title="Join a household"
      description="Enter the invite code a household owner shared with you. One of its owners then lets you in."
      size="sm"
      submitLabel="Continue"
      onSubmit={invite.submit}
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <InviteField invite={invite} />
    </Dialog>
  );
}
