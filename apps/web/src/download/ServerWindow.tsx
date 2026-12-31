import type { IconName } from "@moneymap/client/look/icons";
import { Icon } from "../ui/Icon";
import { SERVER } from "./server";

export const ServerWindow = () => (
  <div className="server-window" role="img" aria-label="The server’s app, with your records online">
    <div className="server-window-bar">
      {SERVER.name}
      <svg width="58" height="12" viewBox="0 0 58 12" fill="none" stroke="currentColor" aria-hidden>
        <path d="M1 6h10M24.500 1.500h9v9h-9zM47 1l10 10M57 1 47 11" strokeWidth="1.3" />
      </svg>
    </div>
    <div className="server-window-main">
      <div className="server-window-status">
        <Icon name="home" size={40} />
        <span>
          <Icon name="check" size={16} />
        </span>
      </div>
      <strong>Your records are online</strong>
      <span>HOME-PC</span>
      <div className="server-window-open">Open MoneyMap</div>
      <div className="server-window-rows">
        <Row icon="drive" title="Backups" detail="Last one today at 3:00 AM" />
        <Row icon="key" title="Recovery key" detail="Saved" />
      </div>
    </div>
  </div>
);

const Row = ({ icon, title, detail }: { icon: IconName; title: string; detail: string }) => (
  <div>
    <Icon name={icon} size={20} />
    <span>
      <b>{title}</b>
      {detail}
    </span>
  </div>
);
