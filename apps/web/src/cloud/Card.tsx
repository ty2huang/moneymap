import type { HouseholdDetails } from "@moneymap/client/cloud/members";
import { type ReactNode, useId } from "react";

// For each part of the household page.
export interface CardProps {
  householdId: string;
  details: HouseholdDetails;
  isOwner: boolean;
}

interface LayoutProps {
  title: string;
  // How many are in it.
  count?: number;
  text?: string;
  help?: ReactNode;
  className?: string;
  children: ReactNode;
}

export function Card({ title, count, text, help, className = "", children }: LayoutProps) {
  const id = useId();
  return (
    <section className={`card ${className}`} aria-labelledby={id}>
      <header className="card-header">
        <div>
          <h2 id={id}>
            {title} {count !== undefined && <span className="count-pill">{count}</span>}
          </h2>
          {text && <p>{text}</p>}
        </div>
        {help}
      </header>
      {children}
    </section>
  );
}
