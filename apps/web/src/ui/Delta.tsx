import { type Currency, money } from "@moneymap/client/lib/money";
import { Icon } from "./Icon";

interface Props {
  // Null if it's not known.
  cents: number | null;
  // Out of what it changed from, to show as a percentage.
  of?: number | null;
  currency: Currency;
}

const LEAST = 50;

export const percent = (ratio: number, digits = 1) =>
  ratio.toLocaleString("en-CA", {
    style: "percent",
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

export function Delta({ cents, of, currency }: Props) {
  if (cents === null) return <span className="muted">—</span>;
  // Less than half a dollar would show as $0.
  if (Math.abs(cents) < LEAST) return <span className="muted">No change</span>;
  const isUp = cents > 0;
  return (
    <span
      className={`delta ${isUp ? "delta-up" : "delta-down"}`}
      title={money(cents, currency, { signed: true })}
    >
      <Icon name={isUp ? "arrowUp" : "arrowDown"} size={13} />
      {money(Math.abs(cents), currency, { whole: true })}
      {of ? (
        <span className="delta-pct">
          ({isUp ? "+" : "−"}
          {percent(Math.abs(cents / of))})
        </span>
      ) : null}
    </span>
  );
}
