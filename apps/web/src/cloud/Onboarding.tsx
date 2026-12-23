import type { Household, User } from "@moneymap/contract/cloud";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, type SubmitEvent, useState } from "react";
import { Avatar } from "../app/Avatar";
import { Brand } from "../app/Brand";
import { Field } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";
import { households } from "./api";
import { CreateHousehold } from "./CreateHousehold";
import { inviteCodeIn } from "./invite";
import { SignOut } from "./SignOut";

const lastWordOf = (name: string) => name.trim().split(/\s+/).at(-1) ?? "";
const firstWordOf = (name: string) => name.trim().split(/\s+/)[0] ?? "";

interface Props {
  user: User;
  waitingFor: Household[];
  onInvite: (code: string) => void;
  onCreated: (householdId: string) => void;
  // Missing if there's no household to go back to.
  onBack?: (() => void) | undefined;
}

export function Onboarding({ user, waitingFor, onInvite, onCreated, onBack }: Props) {
  return (
    <OnboardLayout user={user}>
      {onBack && <BackButton onClick={onBack} />}
      <div className="onboard-intro">
        <h1>{onBack ? "Another household" : `Welcome, ${firstWordOf(user.name)}`}</h1>
        <p>
          Everything here lives in a <strong>household</strong>: a shared space for accounts, assets
          and transactions. Its records are kept on a computer you choose.
        </p>
      </div>
      {waitingFor.map((household) => (
        <Waiting key={household.id} household={household} />
      ))}
      <section className="card onboard-card">
        <div className="onboard-icon">
          <Icon name="users" size={22} />
        </div>
        <h2>Join a household</h2>
        <p>Ask one of its owners for an invite link. They let you in after you open it.</p>
        <UseInvite onInvite={onInvite} />
      </section>
      <section className="card onboard-card">
        <div className="onboard-icon">
          <Icon name="home" size={22} />
        </div>
        <h2>Create a household</h2>
        <p>You’ll be the owner.</p>
        <CreateHousehold
          placeholder={`The ${lastWordOf(user.name)} Household`}
          onCreated={onCreated}
        />
      </section>
    </OnboardLayout>
  );
}

export const BackButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" className="btn btn-ghost btn-sm onboard-back" onClick={onClick}>
    <Icon name="arrowLeft" size={16} /> Back
  </button>
);

interface LayoutProps {
  user: User;
  isWide?: boolean;
  children: ReactNode;
}

export const OnboardLayout = ({ user, isWide, children }: LayoutProps) => (
  <div className="onboard">
    <header className="onboard-top">
      <Brand />
      <div className="onboard-user">
        <Avatar person={{ userId: user.id, name: user.name, role: "viewer" }} size={28} />
        <span className="onboard-email">{user.email}</span>
        <SignOut />
      </div>
    </header>
    <main className={`onboard-main ${isWide ? "is-wide" : ""}`}>{children}</main>
  </div>
);

function Waiting({ household: { id, name } }: { household: Household }) {
  const queries = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => households.cancelJoinRequest({ householdId: id }),
    onError: () => toast("That couldn’t be cancelled. Try again.", "error"),
    onSettled: () => queries.invalidateQueries({ queryKey: ["me"] }),
  });
  return (
    <section className="card onboard-waiting">
      <Icon name="clock" size={20} />
      <div>
        <h2>Waiting to join {name}</h2>
        <p>An owner has to let you in. This page changes as soon as they do.</p>
      </div>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        aria-label={`Stop asking to join ${name}`}
        disabled={cancel.isPending}
        onClick={() => cancel.mutate()}
      >
        Cancel
      </button>
    </section>
  );
}

function UseInvite({ onInvite }: { onInvite: Props["onInvite"] }) {
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();

  function submit(e: SubmitEvent) {
    e.preventDefault();
    const code = inviteCodeIn(typed);
    if (code) onInvite(code);
    else setError("Paste the whole link, or type its last 8 letters and numbers.");
  }
  return (
    <form className="form-stack" noValidate onSubmit={submit}>
      <Field label="Invite link or code" error={error}>
        {(field) => (
          <input
            {...field}
            className="input"
            autoComplete="off"
            spellCheck={false}
            value={typed}
            onChange={(e) => {
              setTyped(e.target.value);
              setError(undefined);
            }}
          />
        )}
      </Field>
      <button type="submit" className="btn btn-secondary btn-block">
        Continue
      </button>
    </form>
  );
}
