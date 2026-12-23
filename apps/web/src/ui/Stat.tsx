import type { ReactNode } from "react";
import { Icon, type IconName } from "./Icon";

interface Props {
  label: string;
  icon: IconName;
  value: ReactNode;
  note: ReactNode;
}

export const Stat = ({ label, icon, value, note }: Props) => (
  <div className="card stat">
    <div className="stat-label">
      <Icon name={icon} size={15} /> {label}
    </div>
    <div className="stat-value">{value}</div>
    <div className="stat-sub">{note}</div>
  </div>
);
