import type { Totals } from "@moneymap/client/data/reports";
import { owedOf, ownedOf } from "@moneymap/client/data/totals";
import type { Currency } from "@moneymap/client/lib/money";
import { type OverviewPart, OWE_PARTS, OWN_PARTS } from "@moneymap/client/overview/parts";
import { amountText } from "@moneymap/client/overview/summary";
import { Link } from "@tanstack/react-router";
import { Icon } from "../ui/Icon";
import { PlainList } from "../ui/PlainList";
import { OverviewCard, PATHS } from "./OverviewCard";

interface Props {
  // Undefined until the server has worked them out.
  totals: Totals | undefined;
  home: Currency;
}

export function Breakdown({ totals, home }: Props) {
  const owned = totals && ownedOf(totals);
  const owed = totals && owedOf(totals);
  // Both bars are on one scale, so their lengths can be compared.
  const side = { totals, home, most: Math.max(owned ?? 0, owed ?? 0) };
  return (
    <>
      <Side title="What you own" parts={OWN_PARTS} total={owned} {...side} />
      <Side title="What you owe" parts={OWE_PARTS} total={owed} {...side} />
    </>
  );
}

interface SideProps extends Props {
  title: string;
  parts: readonly OverviewPart[];
  total: number | undefined;
  most: number;
}

function Side({ title, parts, totals, total = 0, most, home }: SideProps) {
  const amounts = parts.map(({ label, of, series, page }) => ({
    label,
    page,
    value: totals && of(totals),
    color: `var(--series-${series})`,
  }));
  return (
    <OverviewCard title={title} total={amountText(totals && total, home)}>
      {/* The list below says the same. */}
      <div className="own-track" aria-hidden="true">
        {total > 0 && (
          <div className="own-bar" style={{ width: `${(total / most) * 100}%` }}>
            {amounts.map(
              ({ label, value = 0, color }) =>
                value > 0 && (
                  <span key={label} style={{ flex: `${value} 1 0`, background: color }} />
                ),
            )}
          </div>
        )}
      </div>
      <PlainList className="own-parts">
        {amounts.map(({ label, page, value, color }) => (
          <li key={label}>
            <Link to={PATHS[page]}>
              <span className="swatch" style={{ background: color }} />
              <span className="own-label">{label}</span>
              <span className="own-value">{amountText(value, home)}</span>
              <Icon name="chevronRight" size={16} />
            </Link>
          </li>
        ))}
      </PlainList>
    </OverviewCard>
  );
}
