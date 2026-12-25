import type { IconName } from "@moneymap/client/look/icons";
import type { ReactNode } from "react";
import { Icon } from "./Icon";

interface Props {
  label: string;
  icon?: IconName;
  value: ReactNode;
  note?: ReactNode;
  isPrimary?: boolean;
}

export const Stat = ({ label, icon, value, note, isPrimary }: Props) => (
  <div className={`card stat ${isPrimary ? "is-primary" : ""}`}>
    <div className="stat-label">
      {icon && <Icon name={icon} size={16} />}
      {label}
    </div>
    <div className="stat-value">{value}</div>
    {note && <div className="stat-sub">{note}</div>}
  </div>
);
