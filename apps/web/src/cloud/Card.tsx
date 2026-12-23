import { type ReactNode, useId } from "react";
import type { HouseholdDetails } from "./householdDetails";

// For each part of the household page.
export interface CardProps {
  householdId: string;
  details: HouseholdDetails;
  isOwner: boolean;
}

interface LayoutProps {
  title: string;
  text?: string;
  action?: ReactNode;
  children: ReactNode;
}

export function Card({ title, text, action, children }: LayoutProps) {
  const id = useId();
  return (
    <section className="card" aria-labelledby={id}>
      <div className="card-header">
        <div>
          <h2 id={id}>{title}</h2>
          {text && <p>{text}</p>}
        </div>
        {action}
      </div>
      <div className="card-body">{children}</div>
    </section>
  );
}
