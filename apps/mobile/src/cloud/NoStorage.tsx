import { Button, ButtonRow } from "../ui/Button";
import { Outside } from "../ui/Outside";
import { signOut } from "./api";

export const NoStorage = ({ onRetry }: { onRetry: () => void }) => (
  <Outside
    icon="alert"
    isOff
    title="This phone can’t remember you"
    text="MoneyMap has to keep a key on it, and that didn’t work. Free up some space, or restart your phone."
    footer={<Button label="Sign out" look="ghost" onPress={signOut} />}
  >
    <ButtonRow>
      <Button label="Try again" onPress={onRetry} />
    </ButtonRow>
  </Outside>
);
