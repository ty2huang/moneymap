import type { IconName } from "@moneymap/client/look/icons";
import type { Household, User } from "@moneymap/contract/cloud";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type ReactNode, type SubmitEvent, useState } from "react";
import { Avatar } from "../app/Avatar";
import { Brand } from "../app/Brand";
import { focusOnMount } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { PlainList } from "../ui/PlainList";
import { toast } from "../ui/toast";
import { households } from "./api";
import { NameFields, useNewHousehold } from "./CreateHousehold";
import { JoinHousehold } from "./JoinHousehold";
import { PairingFields } from "./pairing";
import { SignOut } from "./SignOut";
import { Step } from "./Step";

const firstWordOf = (name: string) => name.trim().split(/\s+/)[0] ?? "";

const submitting = (submit: () => void) => (e: SubmitEvent) => {
  e.preventDefault();
  submit();
};

interface Props {
  user: User;
  waitingFor: Household[];
  // An invite code that didn't work, to correct.
  typedInvite?: string | undefined;
  onInvite: (code: string) => void;
  onCreated: (householdId: string) => void;
}

// On "start", people who asked to join a household see that they're waiting, and others choose what to do.
type StepName = "start" | "choose" | "name" | "computer" | "join";

export function Onboarding({ user, waitingFor, typedInvite, onInvite, onCreated }: Props) {
  const [step, setStep] = useState<StepName>(typedInvite === undefined ? "start" : "join");
  // Here, so that it's kept when someone goes back a step.
  const made = useNewHousehold(onCreated);
  const go = (to: StepName) => () => setStep(to);
  const isWaiting = !!waitingFor.length;

  let content: ReactNode;
  if (step === "name") {
    content = (
      <Step
        key="name"
        title="Name your household"
        text="Everyone you invite sees this name."
        place={{ step: 1, of: 2 }}
        onBack={go("choose")}
      >
        <form
          className="form-stack"
          noValidate
          onSubmit={submitting(() => made.hasName() && go("computer")())}
        >
          <NameFields made={made} nameRef={focusOnMount} />
          <button type="submit" className="btn btn-primary btn-lg btn-block">
            Continue
          </button>
        </form>
      </Step>
    );
  } else if (step === "computer") {
    content = (
      <Step
        key="computer"
        title="Connect your home computer"
        text="Your records are kept there, not with us."
        place={{ step: 2, of: 2 }}
        onBack={go("name")}
        isBusy={made.isBusy}
      >
        <form className="form-stack" noValidate onSubmit={submitting(made.submit)}>
          <PairingFields pairing={made.pairing} isBusy={made.isBusy} />
          <button
            type="submit"
            className="btn btn-primary btn-lg btn-block"
            disabled={made.isBusy || made.pairing.isLooking}
          >
            {made.isBusy ? "Creating…" : "Create household"}
          </button>
        </form>
      </Step>
    );
  } else if (step === "join") {
    content = (
      <Step
        key="join"
        title="Join a household"
        text="Ask one of its owners for the code or link."
        onBack={go("choose")}
      >
        <JoinHousehold typedInvite={typedInvite} onInvite={onInvite} />
      </Step>
    );
  } else if (step === "start" && isWaiting) {
    content = <Waiting key={waitingFor.length} waitingFor={waitingFor} onOther={go("choose")} />;
  } else {
    content = (
      <Step
        key="choose"
        title={`Welcome, ${firstWordOf(user.name)}`}
        text="Create a household, or join one."
        onBack={isWaiting ? go("start") : undefined}
      >
        <div className="choices">
          <Choice
            icon="home"
            title="Create a household"
            text="Just you, or people you invite"
            onClick={go("name")}
          />
          <Choice
            icon="key"
            title="Join a household"
            text="With an invite code or link"
            onClick={go("join")}
          />
        </div>
      </Step>
    );
  }
  return <OnboardLayout user={user}>{content}</OnboardLayout>;
}

interface ChoiceProps {
  icon: IconName;
  title: string;
  text: string;
  onClick: () => void;
}

const Choice = ({ icon, title, text, onClick }: ChoiceProps) => (
  <button type="button" className="choice" onClick={onClick}>
    <span className="choice-icon">
      <Icon name={icon} size={24} />
    </span>
    <span className="choice-text">
      <strong>{title}</strong>
      <span>{text}</span>
    </span>
    <Icon name="chevronRight" size={20} />
  </button>
);

export const BackButton = ({ onClick }: { onClick: () => void }) => (
  <button type="button" className="btn btn-ghost btn-sm onboard-back" onClick={onClick}>
    <Icon name="arrowLeft" size={16} /> Back
  </button>
);

interface LayoutProps {
  user: User;
  // For a page of the app, instead of a step.
  isPage?: boolean;
  children: ReactNode;
}

export const OnboardLayout = ({ user, isPage = false, children }: LayoutProps) => (
  <div className={`onboard ${isPage ? "is-page" : ""}`}>
    <header className="onboard-top">
      <Brand />
      <div className="onboard-user">
        <Avatar person={{ userId: user.id, name: user.name, role: "viewer" }} size={28} />
        <span className="onboard-email">{user.email}</span>
        <SignOut />
      </div>
    </header>
    <main className="onboard-main">{children}</main>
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

interface WaitingProps {
  waitingFor: Household[];
  onOther: () => void;
}

function Waiting({ waitingFor, onOther }: WaitingProps) {
  const [first, ...others] = waitingFor;
  return (
    <Step
      icon="clock"
      title={first && !others.length ? `Waiting for ${first.name}` : "Waiting to be let in"}
      text="This page opens the household once an owner lets you in."
    >
      {others.length ? (
        <PlainList className="card waiting-list">
          {waitingFor.map((household) => (
            <li key={household.id}>
              <span>{household.name}</span>
              <CancelRequest household={household} />
            </li>
          ))}
        </PlainList>
      ) : (
        first && <CancelRequest key={first.id} household={first} />
      )}
      <button type="button" className="link" onClick={onOther}>
        Create or join another household
      </button>
    </Step>
  );
}

function CancelRequest({ household: { id, name } }: { household: Household }) {
  const cancel = useCancelRequest(id);
  return (
    <button
      type="button"
      className="btn btn-secondary"
      aria-label={`Cancel your request to join ${name}`}
      disabled={cancel.isPending || cancel.isSuccess}
      onClick={() => cancel.mutate()}
    >
      Cancel request
    </button>
  );
}
