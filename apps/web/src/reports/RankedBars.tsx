import { type Currency, money } from "@moneymap/client/lib/money";
import { shareText } from "@moneymap/client/overview/summary";
import type { Segment } from "@moneymap/client/reports/breakdown";
import { amountIn, type Period, type PivotRow } from "@moneymap/client/reports/pivot";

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
      return amount ? [{ ...segment, amount }] : [];
    })
    .sort((a, b) => Number(a.isOther) - Number(b.isOther) || b.amount - a.amount);
  const total = amounts.reduce((sum, { amount }) => sum + amount, 0);
  const most = Math.max(...amounts.map(({ amount }) => amount), 1);
  return (
    <ul className="ranked">
      {amounts.map(({ row, color, amount }) => (
        <li key={row.id}>
          <button type="button" className="ranked-row" onClick={() => onOpen(row, period)}>
            <span className="ranked-label">{row.label}</span>
            <span className="ranked-amount">{money(amount, home, { whole: true })}</span>
            <span className="ranked-share">{amount > 0 && shareText(amount, total)}</span>
            <span className="ranked-track" aria-hidden="true">
              <span style={{ width: `${Math.max(0, amount / most) * 100}%`, background: color }} />
            </span>
          </button>
        </li>
      ))}
    </ul>
  );
}
