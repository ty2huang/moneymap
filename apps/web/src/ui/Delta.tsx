import { type Currency, money } from "@moneymap/client/lib/money";
import { percent } from "@moneymap/client/lib/percent";
import { Icon } from "./Icon";

interface Props {
  // Null if it's not known.
  cents: number | null;
  // Out of what it changed from, to show as a percentage.
  of?: number | null;
  currency: Currency;
}

export function Delta({ cents, of, currency }: Props) {
  if (cents === null) return <span className="muted">—</span>;
  if (!cents) return <span className="muted">No change</span>;
  const isUp = cents > 0;
  return (
    <span className={`delta ${isUp ? "delta-up" : "delta-down"}`}>
      <Icon name={isUp ? "arrowUp" : "arrowDown"} size={13} />
      {money(Math.abs(cents), currency)}
      {of ? (
        <span className="delta-pct">
          ({isUp ? "+" : "−"}
          {percent(Math.abs(cents / of))})
        </span>
      ) : null}
    </span>
  );
}
