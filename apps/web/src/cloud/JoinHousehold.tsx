import { inviteCodeIn } from "@moneymap/client/cloud/inviteCode";
import { type Ref, type SubmitEvent, useState } from "react";
import { Dialog, Field } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";

type OnInvite = (code: string) => void;

function useTypedInvite(onInvite: OnInvite, before = "") {
  const [typed, setTyped] = useState(before);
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

interface FieldProps {
  invite: ReturnType<typeof useTypedInvite>;
  inputRef?: Ref<HTMLInputElement>;
}

const InviteField = ({ invite, inputRef }: FieldProps) => (
  <Field label="Invite code or link" error={invite.error}>
    {(field) => (
      <input
        {...field}
        ref={inputRef}
        className="input"
        autoComplete="off"
        spellCheck={false}
        placeholder="ABCD-1234"
        value={invite.typed}
        onChange={(e) => invite.type(e.target.value)}
      />
    )}
  </Field>
);

interface JoinProps {
  typedInvite: string | undefined;
  onInvite: OnInvite;
}

export function JoinHousehold({ typedInvite, onInvite }: JoinProps) {
  const invite = useTypedInvite(onInvite, typedInvite);
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    invite.submit();
  };
  return (
    <form className="form-stack" noValidate onSubmit={submit}>
      <InviteField invite={invite} inputRef={focusOnMount} />
      <button type="submit" className="btn btn-primary btn-lg btn-block">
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
