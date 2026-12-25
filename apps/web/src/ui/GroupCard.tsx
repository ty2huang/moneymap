import type { IconName } from "@moneymap/client/look/icons";
import { type ReactNode, useId } from "react";
import { Icon } from "./Icon";

interface Props {
  label: string;
  icon: IconName;
  // After the name.
  badge?: ReactNode;
  totalLabel?: string;
  total?: ReactNode;
  children: ReactNode;
}

export function GroupCard({ label, icon, badge, totalLabel = "Total", total, children }: Props) {
  const id = useId();
  return (
    <section className="card group-card" aria-labelledby={id}>
      <div className="group-header">
        <div className="group-title">
          <span className="group-icon">
            <Icon name={icon} size={16} />
          </span>
          <h2 id={id}>{label}</h2>
          {badge}
        </div>
        {total !== undefined && (
          <div className="group-total">
            <small>{totalLabel}</small>
            {total}
          </div>
        )}
      </div>
      {children}
    </section>
  );
}

export const Count = ({ children }: { children: number }) => (
  <span className="count-pill">{children}</span>
);
