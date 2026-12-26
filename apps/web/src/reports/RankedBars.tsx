import { type Currency, money } from "@moneymap/client/lib/money";
import { shareText } from "@moneymap/client/overview/summary";
import type { Segment } from "@moneymap/client/reports/breakdown";
import { amountIn, hasAmounts, type Period, type PivotRow } from "@moneymap/client/reports/pivot";
import { PlainList } from "../ui/PlainList";

interface Props {
  segments: readonly Segment[];
  period: Period;
  home: Currency;
  onOpen: (row: PivotRow, period: Period) => void;
}

// For a single period, where there's nothing to compare it with but the categories themselves.
export function RankedBars({ segments, period, home, onOpen }: Props) {
  const amounts = segments
    .flatMap((segment) => {
      const amount = amountIn(segment.row, period);
      return amount !== null && hasAmounts(segment.row, period) ? [{ ...segment, amount }] : [];
    })
    .sort((a, b) => Number(a.isOther) - Number(b.isOther) || b.amount - a.amount);
  const sizes = amounts.map(({ amount }) => amount);
  const [least, most] = [Math.min(0, ...sizes), Math.max(0, ...sizes)];
  const percent = (amount: number) => `${(amount / (most - least || 1)) * 100}%`;
  // Of what was spent before refunds, so that no share is above 100%.
  const added = sizes.reduce((sum, amount) => sum + Math.max(0, amount), 0);
  const total = added || -sizes.reduce((sum, amount) => sum + amount, 0);
  return (
    <PlainList className="ranked">
      {amounts.map(({ row, color, amount }) => (
        <li key={row.id}>
          <button type="button" className="ranked-row" onClick={() => onOpen(row, period)}>
            <span className="ranked-label">{row.label}</span>
            <span className="ranked-amount">{money(amount, home, { whole: true })}</span>
            <span className="ranked-share">{shareText(amount, total)}</span>
            <span className="ranked-track" aria-hidden="true">
              <span
                className={amount < 0 ? "is-down" : ""}
                style={{
                  marginLeft: percent(Math.min(0, amount) - least),
                  width: percent(Math.abs(amount)),
                  background: color,
                }}
              />
            </span>
          </button>
        </li>
      ))}
    </PlainList>
  );
}
