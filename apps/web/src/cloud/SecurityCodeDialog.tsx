import { securityCode } from "@moneymap/client/channel/securityCode";
import { Dialog } from "../ui/Dialog";

interface Props {
  serverKey: Uint8Array;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

export const SecurityCodeDialog = ({ serverKey, onClose, returnFocus }: Props) => (
  <Dialog title="Check your connection" size="sm" onClose={onClose} returnFocus={returnFocus}>
    <p className="confirm-text">
      Your records are encrypted between this browser and your household’s computer. To be sure it’s
      the right computer, open MoneyMap Server on it and find its security code. It should be this
      one:
      <code className="security-code">{securityCode(serverKey)}</code>
    </p>
    <p className="confirm-text">
      You only need to do this once in each browser. MoneyMap asks you if the computer ever changes.
    </p>
  </Dialog>
);
