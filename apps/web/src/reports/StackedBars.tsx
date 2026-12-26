import { type Currency, compactMoney, money } from "@moneymap/client/lib/money";
import { monthText } from "@moneymap/client/lib/months";
import type { CSSProperties } from "react";
import { useGridKeys } from "../ui/useGridKeys";
import { usePointerTip } from "../ui/usePointerTip";
import { useWidth } from "../ui/useWidth";
import type { Segment } from "./breakdown";
import { amountIn, type Period, type PivotRow } from "./pivot";
import { labelledOf, scaleOf, ticksFor } from "./scale";

const AXIS = 52;
const TOP = 22;
const BOTTOM = TOP + 180;
const HEIGHT = BOTTOM + 36;
// More bars than fit like this scroll.
const LEAST_SLOT = 26;
const MOST_BAR = 56;
const LEAST_PIECE = 5;
const TOTAL_SPACE = 48;
const LISTED = 5;

interface Props {
  // "Expenses"
  what: string;
  segments: readonly Segment[];
  bars: readonly Period[];
  home: Currency;
  onOpen: (row: PivotRow, period: Period) => void;
}

interface Piece extends Segment {
  amount: number;
  top: number;
  height: number;
  isEnd: boolean;
}

const amountsIn = (segments: readonly Segment[], bar: Period) =>
  segments.flatMap((segment) => {
    const amount = amountIn(segment.row, bar);
    return amount ? [{ ...segment, amount }] : [];
  });

// How far they go up from zero, and down.
const reachOf = (amounts: readonly { amount: number }[]) => ({
  up: amounts.reduce((sum, { amount }) => sum + Math.max(0, amount), 0),
  down: amounts.reduce((sum, { amount }) => sum + Math.min(0, amount), 0),
});

// What takes away from the total, such as refunds, goes down from zero. All are high enough to click.
function stack(
  amounts: readonly (Segment & { amount: number })[],
  yOf: (amount: number) => number,
): Piece[] {
  let up = yOf(0);
  let down = up;
  return amounts.map((segment, i) => {
    const isUp = segment.amount > 0;
    const height = Math.max(LEAST_PIECE, Math.abs(yOf(segment.amount) - yOf(0)));
    const isEnd = !amounts.slice(i + 1).some(({ amount }) => amount > 0 === isUp);
    const top = isUp ? up - height : down;
    if (isUp) up = top;
    else down += height;
    return { ...segment, top, height, isEnd };
  });
}

const showLatest = (box: HTMLElement | null) => {
  if (box) box.scrollLeft = box.scrollWidth;
};

export function StackedBars(props: Props) {
  const [ref, width] = useWidth();
  return (
    <>
      <ul className="breakdown-legend">
        {props.segments.map(({ row, color }) => (
          <li key={row.id}>
            <span className="swatch" style={{ background: color }} />
            {row.label}
          </li>
        ))}
      </ul>
      <div className="breakdown-plot" ref={ref} style={{ height: HEIGHT }}>
        {width > 0 && <Plot {...props} width={width - AXIS} />}
      </div>
    </>
  );
}

function Plot({ what, segments, bars, home, onOpen, width }: Props & { width: number }) {
  const { tip, show, hide } = usePointerTip();
  const amounts = bars.map((bar) => amountsIn(segments, bar));
  const reach = amounts.map(reachOf);
  const ticks = ticksFor(
    Math.min(...reach.map(({ down }) => down)),
    Math.max(...reach.map(({ up }) => up)),
    4,
  );
  const yOf = scaleOf(ticks[0] ?? 0, ticks.at(-1) ?? 0, BOTTOM, TOP);
  const columns = bars.map((bar, i) => {
    const { up, down } = reach[i] ?? { up: 0, down: 0 };
    return { bar, pieces: stack(amounts[i] ?? [], yOf), total: up + down };
  });

  const slot = Math.max(LEAST_SLOT, width / bars.length);
  const full = slot * bars.length;
  const barWidth = Math.min(MOST_BAR, slot * 0.68);
  const centers = bars.map((_, i) => slot * (i + 0.5));
  const labelled = labelledOf(centers);
  const placeOf = ({ row }: Segment, bar: Period) => `${row.id} ${bar.id}`;
  const { propsOf, move } = useGridKeys(
    segments
      .map((segment) =>
        columns.map(({ bar, pieces }) =>
          pieces.some(({ row }) => row === segment.row) ? placeOf(segment, bar) : null,
        ),
      )
      .reverse(),
  );

  const whole = (cents: number) => money(cents, home, { whole: true });
  const tipOf = ({ row, color, amount, isOther }: Piece, bar: Period, total: number) => {
    const parts = isOther
      ? row.rows
          .map((part) => ({ part, amount: amountIn(part, bar) ?? 0 }))
          .filter((part) => part.amount)
          .sort((a, b) => b.amount - a.amount)
      : [];
    return (
      <>
        <strong>{bar.label}</strong>
        <span className="tip-line">
          <i style={{ background: color }} />
          {row.label}
          <b>{whole(amount)}</b>
        </span>
        {parts.slice(0, LISTED).map(({ part, amount }) => (
          <span key={part.id} className="tip-line is-part">
            {part.label}
            <b>{whole(amount)}</b>
          </span>
        ))}
        {parts.length > LISTED && (
          <span className="tip-line is-part">and {parts.length - LISTED} more</span>
        )}
        <span className="tip-line is-total">
          {what}
          <b>{whole(total)}</b>
        </span>
      </>
    );
  };

  return (
    <>
      <svg className="nw-svg breakdown-axis" width={AXIS} height={HEIGHT} aria-hidden="true">
        {ticks.map((tick) => (
          <text key={tick} x={AXIS - 8} y={yOf(tick) + 4} textAnchor="end">
            {compactMoney(tick, home)}
          </text>
        ))}
      </svg>
      <div className="breakdown-scroll" ref={showLatest}>
        {/* biome-ignore lint/a11y/noStaticElementInteractions: the segments in it are the buttons */}
        <div style={{ width: full, height: HEIGHT }} onKeyDown={move}>
          <svg className="nw-svg" width={full} height={HEIGHT} aria-hidden="true">
            {ticks.map((tick) => (
              <line
                key={tick}
                className={tick === 0 ? "nw-zero" : "nw-grid"}
                x1={0}
                x2={full}
                y1={yOf(tick)}
                y2={yOf(tick)}
              />
            ))}
            {columns.map(({ bar, pieces, total }, i) => {
              const x = centers[i];
              const isMonth = bar.id.includes("-");
              const hasYear = isMonth && (i === labelled[0] || bar.id.endsWith("-01"));
              return (
                <g key={bar.id}>
                  {slot >= TOTAL_SPACE && pieces.length > 0 && (
                    <text
                      className="breakdown-total"
                      x={x}
                      y={Math.min(yOf(0), ...pieces.map(({ top }) => top)) - 7}
                      textAnchor="middle"
                    >
                      {compactMoney(total, home, 1)}
                    </text>
                  )}
                  {labelled.includes(i) && (
                    <text x={x} y={BOTTOM + 18} textAnchor="middle">
                      {isMonth ? monthText(bar.id) : bar.label}
                      {hasYear && (
                        <tspan x={x} dy="14">
                          {bar.id.slice(0, 4)}
                        </tspan>
                      )}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          {columns.flatMap(({ bar, pieces, total }, i) =>
            pieces.map((piece) => {
              const { row, color, amount, top, height, isEnd } = piece;
              const place = propsOf(placeOf(piece, bar));
              const content = tipOf(piece, bar, total);
              return (
                <button
                  key={placeOf(piece, bar)}
                  type="button"
                  className={`breakdown-piece ${amount < 0 ? "is-down" : ""} ${isEnd ? "is-end" : ""}`}
                  style={
                    {
                      left: (centers[i] ?? 0) - barWidth / 2,
                      top,
                      width: barWidth,
                      height,
                      "--color": color,
                    } as CSSProperties
                  }
                  aria-label={`${row.label}, ${bar.label}, ${whole(amount)}`}
                  {...place}
                  onClick={() => onOpen(row, bar)}
                  onFocus={(e) => {
                    place.onFocus();
                    if (!e.currentTarget.matches(":focus-visible")) return;
                    const box = e.currentTarget.getBoundingClientRect();
                    show({ x: box.right, y: box.top, content });
                  }}
                  onBlur={hide}
                  onMouseMove={(e) => show({ x: e.clientX, y: e.clientY, content })}
                  onMouseLeave={hide}
                />
              );
            }),
          )}
        </div>
      </div>
      {tip}
    </>
  );
}
