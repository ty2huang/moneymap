import { ago } from "@moneymap/client/lib/dates";

export const OnlineState = ({ isOnline, lastSeen }: { isOnline: boolean; lastSeen?: Date }) => (
  <span className={`state ${isOnline ? "is-ok" : "is-off"}`}>
    {isOnline ? "Online" : lastSeen ? `Offline · last seen ${ago(lastSeen)}` : "Offline"}
  </span>
);
