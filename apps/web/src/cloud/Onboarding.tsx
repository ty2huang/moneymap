import { firstName } from "@moneymap/client/lib/words";
import type { IconName } from "@moneymap/client/look/icons";
import type { Household, User } from "@moneymap/contract/cloud";
import { Activity, type ReactNode, type SubmitEvent, useState } from "react";
import { Avatar } from "../app/Avatar";
import { Brand } from "../app/Brand";
import { focusIfLost, focusOnMount } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { NARROW, useMedia } from "../ui/media";
import { PlainList } from "../ui/PlainList";
import { BackIn } from "./BackIn";
import { CancelRequest } from "./CancelRequest";
import { NameFields, useNewHousehold } from "./CreateHousehold";
import { DevicesPage } from "./DevicesPage";
import { JoinHousehold } from "./JoinHousehold";
import { PairingFields } from "./pairing";
import { SignOut } from "./SignOut";
import { Step } from "./Step";
import { UseComputer } from "./UseComputer";
import { useLinked } from "./useDevices";

const submitting = (submit: () => void) => (e: SubmitEvent) => {
  e.preventDefault();
  submit();
};

interface Props {
  user: User;
  // The ones whose computers don't know this device.
  lockedOut: Household[];
  waitingFor: Household[];
  // The secret of an invite link that didn't work, to correct.
  typedInvite?: string | undefined;
  onInvite: (secret: string) => void;
  onOpen: (householdId: string) => void;
  // For someone who has another household open.
  onClose?: (() => void) | undefined;
}

// On "start", people see the households that they're waiting for or have to get back in to, and others choose what to do.
type StepName = "start" | "choose" | "name" | "computer" | "join" | { recovering: Household };

export function Onboarding(props: Props) {
  const { user, lockedOut, waitingFor, typedInvite, onInvite, onOpen, onClose } = props;
  const [step, setStep] = useState<StepName>(typedInvite === undefined ? "start" : "join");
  // Here, so that it's kept when someone goes back a step.
  const made = useNewHousehold(onOpen);
  const go = (to: StepName) => () => setStep(to);
  const isWaiting = !!waitingFor.length || !!lockedOut.length;

  let content: ReactNode;
  if (typeof step === "object") {
    content = (
      <UseComputer
        key="recovering"
        household={step.recovering}
        onBack={go("start")}
        onOpen={onOpen}
      />
    );
  } else if (step === "name") {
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
        text="Ask one of its owners for an invite link."
        onBack={go(lockedOut.length ? "start" : "choose")}
      >
        <JoinHousehold typedInvite={typedInvite} onInvite={onInvite} />
      </Step>
    );
  } else if (step === "start" && lockedOut.length) {
    content = (
      <BackIn
        key="back in"
        lockedOut={lockedOut}
        waitingFor={waitingFor}
        onBack={onClose}
        onUseComputer={(household) => setStep({ recovering: household })}
        onLink={go("join")}
        onOther={go("choose")}
      />
    );
  } else if (step === "start" && isWaiting) {
    content = <Waiting key={waitingFor.length} waitingFor={waitingFor} onOther={go("choose")} />;
  } else {
    content = (
      <Step
        key="choose"
        title={`Welcome, ${firstName(user)}`}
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
            text="With an invite link"
            onClick={go("join")}
          />
        </div>
      </Step>
    );
  }
  return (
    <OnboardLayout user={user} hasDevices>
      {content}
    </OnboardLayout>
  );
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
  <button
    type="button"
    className="btn btn-ghost btn-sm onboard-back"
    ref={focusIfLost}
    onClick={onClick}
  >
    <Icon name="arrowLeft" size={16} /> Back
  </button>
);

interface LayoutProps {
  user: User;
  // For a page of the app, instead of a step.
  isPage?: boolean;
  // Offers the page about the person's devices, which has to be one that's linked.
  hasDevices?: boolean;
  children: ReactNode;
}

export function OnboardLayout({ user, isPage, hasDevices, children }: LayoutProps) {
  const [showsDevices, setShowsDevices] = useState(false);
  return (
    <div className={`onboard ${isPage || showsDevices ? "is-page" : ""}`}>
      <header className="onboard-top">
        <Brand />
        <div className="onboard-user">
          <Avatar person={{ userId: user.id, name: user.name, role: "viewer" }} size={28} />
          <span className="onboard-email">{user.email}</span>
          {hasDevices && !showsDevices && <DevicesButton onClick={() => setShowsDevices(true)} />}
          <SignOut />
        </div>
      </header>
      <main className="onboard-main">
        {showsDevices && (
          <>
            <BackButton onClick={() => setShowsDevices(false)} />
            <DevicesPage />
          </>
        )}
        {/* Keeps what was typed. */}
        <Activity mode={showsDevices ? "hidden" : "visible"}>{children}</Activity>
      </main>
    </div>
  );
}

function DevicesButton({ onClick }: { onClick: () => void }) {
  const waiting = useLinked().linked.approvals.length;
  const isNarrow = useMedia(NARROW);
  return (
    <button type="button" className="btn btn-ghost btn-sm" onClick={onClick}>
      <Icon name="laptop" size={16} />
      <span className={isNarrow ? "sr-only" : ""}>Your devices</span>
      {waiting > 0 && (
        <span className="count-pill nav-count">
          {waiting}
          <span className="sr-only"> waiting for approval</span>
        </span>
      )}
    </button>
  );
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
