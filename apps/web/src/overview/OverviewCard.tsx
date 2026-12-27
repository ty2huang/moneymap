import type { Page } from "@moneymap/client/data/model";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { Icon } from "../ui/Icon";

export const PATHS = {
  accounts: "/accounts",
  assets: "/assets",
  contributionLimits: "/contribution-limits",
  holdings: "/holdings",
  incomeExpenses: "/income-expenses",
  netWorth: "/net-worth",
  transactions: "/transactions",
} as const satisfies Partial<Record<Page, string>>;

interface Props {
  title: string;
  className?: string;
  // On the right of the title: the page that has more about it, or a total.
  more?: { label: string; page: keyof typeof PATHS };
  total?: string;
  children: ReactNode;
}

export const OverviewCard = ({ title, className = "", more, total, children }: Props) => (
  <section className={`card overview-card ${className}`}>
    <header className="overview-head">
      <h2>{title}</h2>
      {more && (
        <Link to={PATHS[more.page]} className="overview-more">
          {more.label}
          <Icon name="chevronRight" size={16} />
        </Link>
      )}
      {total && <strong>{total}</strong>}
    </header>
    {children}
  </section>
);
