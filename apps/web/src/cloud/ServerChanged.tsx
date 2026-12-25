import { securityCode } from "@moneymap/client/channel/securityCode";
import type { ReactNode } from "react";
import { Outside } from "../app/OpenHousehold";

interface Props {
  serverKey: Uint8Array;
  onTrust: () => void;
  footer: ReactNode;
}

export const ServerChanged = ({ serverKey, onTrust, footer }: Props) => (
  <Outside footer={footer}>
    <h2>Your household’s records are on another computer</h2>
    <p>
      That’s expected if an owner just moved MoneyMap, or installed it again. If you didn’t know
      about it, ask them before you go on.
    </p>
    <p>
      To be sure, open MoneyMap Server on that computer and find its security code. It should be
      this one:
      <code className="security-code">{securityCode(serverKey)}</code>
    </p>
    <button type="button" className="btn btn-primary" onClick={onTrust}>
      It’s the right computer
    </button>
  </Outside>
);
