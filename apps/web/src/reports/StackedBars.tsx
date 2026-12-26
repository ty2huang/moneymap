import { type Currency, compactMoney, money } from "@moneymap/client/lib/money";
import { monthText } from "@moneymap/client/lib/months";
import type { CSSProperties } from "react";
import { PlainList } from "../ui/PlainList";
import { useGridKeys } from "../ui/useGridKeys";
import { usePointerTip } from "../ui/usePointerTip";
import { useWidth } from "../ui/useWidth";
import { type Segment, yearsIn } from "./breakdown";
import { amountIn, hasAmounts, type Period, type PivotRow } from "./pivot";
import { labelledOf, scaleOf, ticksFor, withLeast } from "./scale";

const TOP = 22;
const BOTTOM = TOP + 180;
const HEIGHT = BOTTOM + 36;
// More bars than fit like this scroll.
const LEAST_SLOT = 26;
const MOST_BAR = 56;
const LEAST_PIECE = 5;
// The same for every bar, so that none is higher than one with a larger amount.
const LEAST_BAR = 2;
const LEAST_TARGET = 4;
const GAP = 1.5;
// At most, in the labels.
const LETTER = 7.6;
const LISTED = 5;
const YEAR_WIDTH = 40;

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
  // Where it can be clicked, which is more than what's drawn if that's thin.
  target: { top: number; height: number };
  isEnd: boolean;
}

const amountsIn = (segments: readonly Segment[], bar: Period) =>
  segments.flatMap((segment) => {
    const amount = amountIn(segment.row, bar);
    return amount !== null && hasAmounts(segment.row, bar) ? [{ ...segment, amount }] : [];
  });

// How far they go up from zero, and down.
const reachOf = (amounts: readonly { amount: number }[]) => ({
  up: amounts.reduce((sum, { amount }) => sum + Math.max(0, amount), 0),
  down: amounts.reduce((sum, { amount }) => sum + Math.min(0, amount), 0),
});

// Puts these next to each other from `start`, and gives the top of each.
function topsFrom(start: number, heights: readonly number[], isUp: boolean): number[] {
  let edge = start;
  return heights.map((height) => {
    const top = isUp ? edge - height : edge;
    edge = isUp ? top : top + height;
    return top;
  });
}

// What takes away from the total, such as refunds, goes down from zero. What comes to zero is thin,
// but still there to open.
function stack(
  amounts: readonly (Segment & { amount: number })[],
  yOf: (amount: number) => number,
): Piece[] {
  const zero = yOf(0);
  const { up, down } = reachOf(amounts);
  const isUpward = up > -down || (up === -down && zero > TOP);
  const side = (isUp: boolean) => {
    const own = amounts.filter(({ amount }) => (amount ? amount > 0 : isUpward) === isUp);
    const total = Math.abs(yOf(isUp ? up : down) - zero);
    const height = Math.max(total, LEAST_BAR);
    const heights = withLeast(
      own.map(({ amount }) =>
        total ? (Math.abs(yOf(amount) - zero) / total) * height : height / own.length,
      ),
      LEAST_PIECE,
    );
    const targets = heights.map((height) => Math.max(height, LEAST_TARGET));
    const tops = topsFrom(zero, heights, isUp);
    const targetTops = topsFrom(zero, targets, isUp);
    // The highest one is clicked where it's drawn, and what the thin ones need goes past the ends of
    // the bar. If it has another side, there's no room for that at zero.
    const highest = heights.indexOf(Math.max(...heights));
    const isAlone = own.length === amounts.length;
    const shift = isAlone ? (tops[highest] ?? 0) - (targetTops[highest] ?? 0) : 0;
    return own.map(
      (segment, i): Piece => ({
        ...segment,
        top: tops[i] ?? 0,
        height: heights[i] ?? 0,
        target: { top: (targetTops[i] ?? 0) + shift, height: targets[i] ?? 0 },
        isEnd: i === own.length - 1,
      }),
    );
  };
  return [...side(true), ...side(false)];
}

const widestOf = (texts: readonly string[]) =>
  Math.max(0, ...texts.map((text) => text.length)) * LETTER;

// Starts at the latest, and stays there when the window changes unless it's been scrolled.
function followLatest(box: HTMLElement | null) {
  if (!box) return;
  let isAtLatest = true;
  const follow = () => {
    if (isAtLatest) box.scrollLeft = box.scrollWidth;
  };
  const scrolled = () => {
    isAtLatest = box.scrollLeft + box.clientWidth >= box.scrollWidth - 1;
  };
  follow();
  const resized = new ResizeObserver(follow);
  resized.observe(box);
  if (box.firstElementChild) resized.observe(box.firstElementChild);
  box.addEventListener("scroll", scrolled, { passive: true });
  return () => {
    resized.disconnect();
    box.removeEventListener("scroll", scrolled);
  };
}

export function StackedBars(props: Props) {
  const [ref, width] = useWidth();
  return (
    <>
      <PlainList className="breakdown-legend">
        {props.segments.map(({ row, color }) => (
          <li key={row.id}>
            <span className="swatch" style={{ background: color }} />
            {row.label}
          </li>
        ))}
      </PlainList>
      <div className="breakdown-plot" ref={ref} style={{ minHeight: HEIGHT }}>
        {width > 0 && <Plot {...props} width={width} />}
      </div>
    </>
  );
}

function Plot({ what, segments, bars, home, onOpen, width }: Props & { width: number }) {
  const amounts = bars.map((bar) => amountsIn(segments, bar));
  const reach = amounts.map(reachOf);
  const least = Math.min(...reach.map(({ down }) => down));
  const most = Math.max(...reach.map(({ up }) => up));
  const ticks = least || most ? ticksFor(least, most, 4) : [0];
  const yOf = scaleOf(ticks[0] ?? 0, ticks.at(-1) ?? 0, BOTTOM, TOP);
  const columns = bars.map((bar, i) => {
    const { up, down } = reach[i] ?? { up: 0, down: 0 };
    return { bar, pieces: stack(amounts[i] ?? [], yOf), total: up + down };
  });

  const tickTexts = ticks.map((tick) => compactMoney(tick, home));
  const totalTexts = columns.map(({ total }) => compactMoney(total, home, 1));
  const axis = widestOf(tickTexts) + 10;
  const slot = Math.max(LEAST_SLOT, (width - axis) / bars.length);
  const hasTotals = slot >= widestOf(totalTexts) + 4;
  const full = slot * bars.length;
  const barWidth = Math.min(MOST_BAR, slot * 0.68);
  const centers = bars.map((_, i) => slot * (i + 0.5));
  const labelled = labelledOf(centers);
  const isMonthly = bars.some(({ id }) => id.includes("-"));
  const placeOf = ({ row }: Segment, bar: Period) => `${row.id} ${bar.id}`;
  const latest = columns.findLast(({ pieces }) => pieces.length);
  const [first] = latest?.pieces ?? [];
  const { propsOf, move } = useGridKeys(
    segments.map((segment) =>
      columns.map(({ bar, pieces }) =>
        pieces.some(({ row }) => row === segment.row) ? placeOf(segment, bar) : null,
      ),
    ),
    {
      first: latest && first && placeOf(first, latest.bar),
      columns: columns.map(({ bar, pieces }) =>
        pieces.toSorted((a, b) => a.top - b.top).map((piece) => placeOf(piece, bar)),
      ),
    },
  );
  const years = isMonthly ? yearsIn(bars.map(({ id }) => id)) : [];

  const whole = (cents: number) => money(cents, home, { whole: true });
  const tipOf = ({ row, color, amount, isOther }: Piece, bar: Period, total: number) => {
    const parts = isOther
      ? row.rows
          .map((part) => ({ part, amount: amountIn(part, bar) ?? 0 }))
          .filter(({ part }) => hasAmounts(part, bar))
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

  const { tip, show, hide } = usePointerTip((place: string) => {
    for (const { bar, pieces, total } of columns) {
      const piece = pieces.find((x) => placeOf(x, bar) === place);
      if (piece) return tipOf(piece, bar, total);
    }
    return null;
  });

  return (
    <>
      <svg className="nw-svg breakdown-axis" width={axis} height={HEIGHT} aria-hidden="true">
        {ticks.map((tick, i) => (
          <text key={tick} x={axis - 8} y={yOf(tick) + 4} textAnchor="end">
            {tickTexts[i]}
          </text>
        ))}
      </svg>
      <div className="breakdown-scroll" ref={followLatest}>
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
            {columns.map(({ bar, pieces }, i) => {
              const x = centers[i];
              return (
                <g key={bar.id}>
                  {hasTotals && pieces.length > 0 && (
                    <text
                      className="breakdown-total"
                      x={x}
                      y={Math.min(yOf(0), ...pieces.map(({ top }) => top)) - 7}
                      textAnchor="middle"
                    >
                      {totalTexts[i]}
                    </text>
                  )}
                  {labelled.includes(i) && (
                    <text x={x} y={BOTTOM + 18} textAnchor="middle">
                      {isMonthly ? monthText(bar.id) : bar.label}
                    </text>
                  )}
                </g>
              );
            })}
          </svg>
          {years.map(([year, months]) => {
            const yearWidth = slot * months.length;
            const left = slot * bars.findIndex(({ id }) => id === months[0]);
            return (
              <div
                key={year}
                className="breakdown-year"
                style={{ left, top: BOTTOM + 22, width: yearWidth }}
                aria-hidden="true"
              >
                <span>{yearWidth < YEAR_WIDTH ? `’${year.slice(2)}` : year}</span>
              </div>
            );
          })}
          {columns.flatMap(({ bar, pieces }, i) =>
            pieces.map((piece) => {
              const { row, color, amount, top, height, target, isEnd } = piece;
              const content = placeOf(piece, bar);
              const place = propsOf(content);
              return (
                <button
                  key={content}
                  type="button"
                  className={`breakdown-piece ${amount < 0 ? "is-down" : ""} ${isEnd ? "is-end" : ""}`}
                  style={
                    {
                      left: (centers[i] ?? 0) - barWidth / 2,
                      width: barWidth,
                      ...target,
                      "--top": `${top - target.top}px`,
                      "--height": `${height}px`,
                      "--color": color,
                      "--gap": `${height < LEAST_PIECE - 1 ? 0 : GAP}px`,
                    } as CSSProperties
                  }
                  aria-label={`${row.label}, ${bar.label}, ${whole(amount)}`}
                  {...place}
                  onClick={() => onOpen(row, bar)}
                  onFocus={(e) => {
                    place.onFocus();
                    const button = e.currentTarget;
                    // Once it's scrolled into view, because scrolling hides the tooltip.
                    requestAnimationFrame(() => {
                      if (!button.matches(":focus-visible")) return;
                      const box = button.getBoundingClientRect();
                      show({ x: box.right, y: box.top, content });
                    });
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
