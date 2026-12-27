import { type Currency, money } from "@moneymap/client/lib/money";
import { shareText } from "@moneymap/client/overview/summary";
import { withoutOther } from "@moneymap/client/reports/breakdown";
import { amountIn, hasAmounts, type Period, type PivotRow } from "@moneymap/client/reports/pivot";
import { focusIfLost } from "../ui/focus";
import { Icon } from "../ui/Icon";
import { PlainList } from "../ui/PlainList";
import type { SegmentGroup } from "./BreakdownLegend";

interface Props {
  groups: readonly SegmentGroup[];
  period: Period;
  home: Currency;
  // Null if what's shown isn't all of it.
  net: number | null;
  // The one that was last on its own, which gets focus back.
  lastId: string | null;
  onOpen: (row: PivotRow, period: Period) => void;
  // To see one on its own, here or over time. Left out while one is.
  onChoose: ((id: string) => void) | undefined;
  onTrend: ((id: string) => void) | undefined;
}

// Every category's total, with one scale for all of them.
export function RankedBars(props: Props) {
  const { groups, period, home, net, lastId, onOpen, onChoose, onTrend } = props;
  const lists = groups.map((group) => {
    const rows = withoutOther(group.segments)
      .flatMap((segment) => {
        const amount = amountIn(segment.row, period);
        return amount !== null && hasAmounts(segment.row, period) ? [{ ...segment, amount }] : [];
      })
      .sort((a, b) => b.amount - a.amount);
    return {
      ...group,
      rows,
      total: rows.reduce((sum, { amount }) => sum + amount, 0),
      // Without signs, so that no share is above 100% when there are refunds.
      size: rows.reduce((sum, { amount }) => sum + Math.abs(amount), 0),
    };
  });
  const amounts = lists.flatMap(({ rows }) => rows.map(({ amount }) => amount));
  const [least, most] = [Math.min(0, ...amounts), Math.max(0, ...amounts)];
  const percent = (amount: number) => `${(amount / (most - least || 1)) * 100}%`;
  return (
    <div className="ranked">
      {lists.map(({ id, label, rows, total, size }) => (
        <section key={id} aria-label={label}>
          <h3 className="ranked-head">
            {label}
            <span>{money(total, home)}</span>
          </h3>
          <PlainList>
            {rows.map(({ row, color, amount }) => {
              const hasParts = onChoose !== undefined && row.rows.length > 0;
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    className="ranked-row"
                    title={hasParts ? `Show only ${row.label}` : `Open ${row.label}`}
                    ref={row.id === lastId ? focusIfLost : null}
                    onClick={() => (hasParts ? onChoose(row.id) : onOpen(row, period))}
                  >
                    <span className="ranked-label">{row.label}</span>
                    <span className="ranked-amount">{money(amount, home)}</span>
                    <span className="ranked-share">{shareText(amount, size)}</span>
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
                  {onTrend && (
                    <button
                      type="button"
                      className="icon-btn"
                      title={`See ${row.label} over time`}
                      aria-label={`See ${row.label} over time`}
                      onClick={() => onTrend(row.id)}
                    >
                      <Icon name="bars" size={14} />
                    </button>
                  )}
                </li>
              );
            })}
          </PlainList>
        </section>
      ))}
      {net !== null && (
        <p className="ranked-net">
          Net{" "}
          <span className={net > 0 ? "is-up" : net < 0 ? "is-down" : ""}>
            {money(net, home, { signed: true })}
          </span>
        </p>
      )}
    </div>
  );
}
