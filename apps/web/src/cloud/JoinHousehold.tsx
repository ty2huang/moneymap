import { inviteSecretIn } from "@moneymap/client/identity/invite";
import { type Ref, type SubmitEvent, useState } from "react";
import { Dialog, Field } from "../ui/Dialog";
import { focusOnMount } from "../ui/focus";
import { linkWith } from "./invite";

type OnInvite = (secret: string) => void;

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
      const secret = inviteSecretIn(typed);
      if (secret) onInvite(secret);
      else setError("That’s not a whole invite link. Copy all of it, and paste it here.");
    },
  };
}

interface FieldProps {
  invite: ReturnType<typeof useTypedInvite>;
  inputRef?: Ref<HTMLInputElement>;
}

const InviteField = ({ invite, inputRef }: FieldProps) => (
  <Field label="Invite link" error={invite.error}>
    {(field) => (
      <input
        {...field}
        ref={inputRef}
        className="input"
        autoComplete="off"
        spellCheck={false}
        placeholder={linkWith("…")}
        value={invite.typed}
        onChange={(e) => invite.type(e.target.value)}
      />
    )}
  </Field>
);

interface JoinProps {
  // The secret of one that didn't work, to correct.
  typedInvite: string | undefined;
  onInvite: OnInvite;
}

export function JoinHousehold({ typedInvite, onInvite }: JoinProps) {
  const invite = useTypedInvite(onInvite, typedInvite && linkWith(typedInvite));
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
      description="Paste the invite link that one of its owners sent you. An owner then lets you in."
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
