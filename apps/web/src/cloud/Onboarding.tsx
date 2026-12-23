import type { Household, User } from "@moneymap/contract/cloud";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Avatar } from "../app/Avatar";
import { Brand } from "../app/Brand";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";
import { households } from "./api";
import { CreateHousehold } from "./CreateHousehold";
import { JoinHousehold } from "./JoinHousehold";
import { SignOut } from "./SignOut";

const firstWordOf = (name: string) => name.trim().split(/\s+/)[0] ?? "";

interface Props {
  user: User;
  waitingFor: Household[];
  onInvite: (code: string) => void;
  onCreated: (householdId: string) => void;
}

export function Onboarding({ user, waitingFor, onInvite, onCreated }: Props) {
  return (
    <OnboardLayout user={user}>
      <div className="onboard-intro">
        <h1>Welcome, {firstWordOf(user.name)}</h1>
        <p>
          Everything here lives in a <strong>household</strong>: a shared space for accounts, assets
          and transactions. Create one, or ask to join one someone has already set up.
        </p>
      </div>
      {!!waitingFor.length && (
        <div className="stack waiting-list">
          {waitingFor.map((household) => (
            <Waiting key={household.id} household={household} />
          ))}
        </div>
      )}
      <div className="onboard-grid">
        <section className="card onboard-card">
          <div className="onboard-icon">
            <Icon name="home" size={22} />
          </div>
          <h2>Create a household</h2>
          <p>Start fresh. You’ll be the owner and can invite others whenever you’re ready.</p>
          <CreateHousehold user={user} onCreated={onCreated} />
        </section>
        <section className="card onboard-card">
          <div className="onboard-icon">
            <Icon name="key" size={22} />
          </div>
          <h2>Join with an invite code</h2>
          <p>
            Ask a household owner for their code or invite link. Once you’ve asked to join, one of
            its owners lets you in.
          </p>
          <JoinHousehold onInvite={onInvite} />
        </section>
      </div>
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
  // For a single card, or a page of the app.
  width?: "card" | "page";
  children: ReactNode;
}

export const OnboardLayout = ({ user, width, children }: LayoutProps) => (
  <div className="onboard">
    <header className="onboard-top">
      <Brand />
      <div className="onboard-user">
        <Avatar person={{ userId: user.id, name: user.name, role: "viewer" }} size={28} />
        <span className="onboard-email">{user.email}</span>
        <SignOut />
      </div>
    </header>
    <main className={`onboard-main ${width ? `is-${width}` : ""}`}>{children}</main>
  </div>
);

export function useCancelRequest(householdId: string) {
  const queries = useQueryClient();
  return useMutation({
    mutationFn: () => households.cancelJoinRequest({ householdId }),
    onError: () => toast("That couldn’t be cancelled. Try again.", "error"),
    onSettled() {
      // Not returned, because it would stay busy for as long as the cloud can't be reached.
      void queries.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

function Waiting({ household: { id, name } }: { household: Household }) {
  const cancel = useCancelRequest(id);
  return (
    <section className="card waiting-card">
      <div className="onboard-icon">
        <Icon name="clock" size={22} />
      </div>
      <div className="waiting-text">
        <h2>Waiting for {name}</h2>
        <p>
          You’ll have access once one of its owners lets you in. This page changes when they do.
        </p>
      </div>
      <div className="waiting-actions">
        <button
          type="button"
          className="btn btn-ghost btn-sm"
          aria-label={`Cancel your request to join ${name}`}
          disabled={cancel.isPending || cancel.isSuccess}
          onClick={() => cancel.mutate()}
        >
          Cancel request
        </button>
      </div>
    </section>
  );
}
