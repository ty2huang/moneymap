import type { User } from "@moneymap/contract/cloud";
import { OnboardLayout } from "./Onboarding";
import { Step } from "./Step";

interface Props {
  user: User;
  onRetry: () => void;
}

export const NoStorage = ({ user, onRetry }: Props) => (
  <OnboardLayout user={user}>
    <Step
      icon="alert"
      title="This browser can’t remember you"
      text="MoneyMap has to keep a key in it, and that didn’t work. Leave the private window, free up some space, or use another browser."
    >
      <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onRetry}>
        Try again
      </button>
    </Step>
  </OnboardLayout>
);
