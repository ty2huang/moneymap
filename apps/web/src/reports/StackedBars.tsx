import { type Currency, compactMoney, money } from "@moneymap/client/lib/money";
import { monthText } from "@moneymap/client/lib/months";
import { type Segment, yearsIn } from "@moneymap/client/reports/breakdown";
import { amountIn, hasAmounts, type Period, type PivotRow } from "@moneymap/client/reports/pivot";
import { labelledOf, scaleOf, ticksFor, withLeast } from "@moneymap/client/reports/scale";
import type { CSSProperties } from "react";
import { PlainList } from "../ui/PlainList";
import { useGridKeys } from "../ui/useGridKeys";
import { usePointerTip } from "../ui/usePointerTip";
import { useWidth } from "../ui/useWidth";

// Fits the total, or the places to click for eight thin pieces.
const TOP = 32;
const BOTTOM = TOP + 180;
const HEIGHT = BOTTOM + 36;
// More bars than fit like this scroll.
const LEAST_SLOT = 26;
const LEAST_PAIR_SLOT = 44;
const MOST_BAR = 56;
const MOST_PAIRED_BAR = 24;
// Between the two bars of a pair.
const PAIR_GAP = 2;
const LEAST_PIECE = 5;
// The same for every bar, so that none is higher than one with a larger amount.
const LEAST_BAR = 2;
const LEAST_TARGET = 4;
const GAP = 1.5;
// At most, in the labels.
const LETTER = 7.6;
const LISTED = 5;
const YEAR_WIDTH = 40;

export interface Stack {
  // "Expenses"
  label: string;
  segments: readonly Segment[];
}

interface Props {
  // One, or income and what went out as a pair beside each other.
  stacks: readonly Stack[];
  bars: readonly Period[];
  home: Currency;
  onOpen: (row: PivotRow, period: Period) => void;
}

interface Piece extends Segment {
  amount: number;
  top: number;
  height: number;
  // Where it can be clicked. If it's drawn too thin for that, this is past the end of the bar.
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
    const tops = topsFrom(zero, heights, isUp);
    const isThin = (height: number) => height < LEAST_TARGET;
    const past = topsFrom(
      isUp ? zero - height : zero + height,
      heights.map((height) => (isThin(height) ? LEAST_TARGET : 0)),
      isUp,
    );
    return own.map((segment, i): Piece => {
      const [top = 0, height = 0] = [tops[i], heights[i]];
      return {
        ...segment,
        top,
        height,
        target: isThin(height) ? { top: past[i] ?? 0, height: LEAST_TARGET } : { top, height },
        isEnd: i === own.length - 1,
      };
    });
  };
  return [...side(true), ...side(false)];
}

const shortText = (cents: number, home: Currency) =>
  compactMoney(cents, home, Math.abs(cents) < 1000_00 ? 0 : 1);
// Short for thousands, and exact below that.
const labelText = (cents: number, home: Currency) =>
  Math.abs(cents) >= 1000_00 ? shortText(cents, home) : money(cents, home);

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
  const [left, right] = props.stacks;
  return (
    <>
      <div className="breakdown-plot" ref={ref} style={{ minHeight: HEIGHT }}>
        {width > 0 && <Plot {...props} width={width} />}
      </div>
      {left && right && (
        <PlainList className="breakdown-key">
          <li>
            <i style={{ background: "var(--income-1)" }} />
            Left bar: {left.label.toLowerCase()}
          </li>
          <li>
            <i style={{ background: "var(--series-1)" }} />
            Right bar: {right.label.toLowerCase()}
          </li>
          <li>Above each pair: net</li>
        </PlainList>
      )}
    </>
  );
}

function Plot({ stacks, bars, home, onOpen, width }: Props & { width: number }) {
  const isPair = stacks.length > 1;
  const amounts = bars.map((bar) => stacks.map(({ segments }) => amountsIn(segments, bar)));
  const reach = amounts.flat().map(reachOf);
  const least = Math.min(...reach.map(({ down }) => down));
  const most = Math.max(...reach.map(({ up }) => up));
  const ticks = least || most ? ticksFor(least, most, 4) : [0];
  const yOf = scaleOf(ticks[0] ?? 0, ticks.at(-1) ?? 0, BOTTOM, TOP);
  const columns = bars.map((bar, i) => {
    const own = stacks.map(({ label }, at) => {
      const list = amounts[i]?.[at] ?? [];
      const total = list.reduce((sum, { amount }) => sum + amount, 0);
      return { label, pieces: stack(list, yOf), total };
    });
    const [first, second] = own;
    return {
      bar,
      stacks: own,
      pieces: own.flatMap(({ pieces }) => pieces),
      total: (first?.total ?? 0) - (second?.total ?? 0),
    };
  });

  const tickTexts = ticks.map((tick) => compactMoney(tick, home));
  const axis = widestOf(tickTexts) + 10;
  const room = (width - axis) / bars.length;
  const totalsAs = (textOf: typeof labelText) =>
    columns.map(({ total }) => (isPair && total > 0 ? "+" : "") + textOf(total, home));
  const exactTexts = totalsAs(labelText);
  const totalTexts = widestOf(exactTexts) + 4 > room ? totalsAs(shortText) : exactTexts;
  const labelWidth = widestOf(totalTexts) + 4;
  // The net has nowhere else to be, so pairs always have room for it.
  const leastSlot = isPair ? Math.max(LEAST_PAIR_SLOT, labelWidth) : LEAST_SLOT;
  const slot = Math.max(leastSlot, room);
  const hasTotals = slot >= labelWidth;
  const full = slot * bars.length;
  const barWidth = isPair
    ? Math.min(MOST_PAIRED_BAR, slot * 0.36)
    : Math.min(MOST_BAR, slot * 0.68);
  const centers = bars.map((_, i) => slot * (i + 0.5));
  const leftOf = (i: number, at: number) =>
    (centers[i] ?? 0) + (isPair ? (at ? PAIR_GAP / 2 : -barWidth - PAIR_GAP / 2) : -barWidth / 2);
  const labelled = labelledOf(centers);
  const isMonthly = bars.some(({ id }) => id.includes("-"));
  const placeOf = ({ row }: Segment, bar: Period) => `${row.id} ${bar.id}`;
  const latest = columns.findLast(({ pieces }) => pieces.length);
  const [first] = latest?.pieces ?? [];
  const { propsOf, move } = useGridKeys(
    stacks
      .flatMap(({ segments }) => segments)
      .map((segment) =>
        columns.map(({ bar, pieces }) =>
          pieces.some(({ row }) => row === segment.row) ? placeOf(segment, bar) : null,
        ),
      ),
    {
      first: latest && first && placeOf(first, latest.bar),
      // Down from the end of the left bar is the top of the right one.
      columns: columns.map(({ bar, stacks }) =>
        stacks.flatMap(({ pieces }) =>
          pieces.toSorted((a, b) => a.top - b.top).map((piece) => placeOf(piece, bar)),
        ),
      ),
    },
  );
  const years = isMonthly ? yearsIn(bars.map(({ id }) => id)) : [];

  const inHome = (cents: number) => money(cents, home);
  const tipOf = (
    { row, color, amount, isOther }: Piece,
    { bar, total: net }: { bar: Period; total: number },
    { label, total }: { label: string; total: number },
  ) => {
    const parts = isOther
      ? row.rows
          .map((part) => ({ part, amount: amountIn(part, bar) ?? 0 }))
          .filter(({ part }) => hasAmounts(part, bar))
          .sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount))
      : [];
    return (
      <>
        <strong>{bar.label}</strong>
        <span className="tip-line">
          <i style={{ background: color }} />
          {row.label}
          <b>{inHome(amount)}</b>
        </span>
        {parts.slice(0, LISTED).map(({ part, amount }) => (
          <span key={part.id} className="tip-line is-part">
            {part.label}
            <b>{inHome(amount)}</b>
          </span>
        ))}
        {parts.length > LISTED && (
          <span className="tip-line is-part">and {parts.length - LISTED} more</span>
        )}
        <span className="tip-line is-total">
          {label}
          <b>{inHome(total)}</b>
        </span>
        {isPair && (
          <span className="tip-line">
            Net
            <b>{money(net, home, { signed: true })}</b>
          </span>
        )}
      </>
    );
  };

  const { tip, show, hide } = usePointerTip((place: string) => {
    for (const column of columns) {
      for (const stack of column.stacks) {
        const piece = stack.pieces.find((x) => placeOf(x, column.bar) === place);
        if (piece) return tipOf(piece, column, stack);
      }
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
            {columns.map(({ bar, pieces, total }, i) => {
              const x = centers[i];
              return (
                <g key={bar.id}>
                  {hasTotals && pieces.length > 0 && (
                    <text
                      className={`breakdown-total ${isPair && total ? (total > 0 ? "is-up" : "is-down") : ""}`}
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
                style={{
                  left,
                  top: BOTTOM + 22,
                  width: yearWidth,
                  textAlign: months.length > 1 ? "left" : "center",
                }}
                aria-hidden="true"
              >
                <span>{yearWidth < YEAR_WIDTH ? `’${year.slice(2)}` : year}</span>
              </div>
            );
          })}
          {columns.flatMap(({ bar, stacks }, i) =>
            stacks.map(({ label, pieces }, at) => (
              <fieldset
                key={`${bar.id} ${label}`}
                className="breakdown-stack"
                aria-label={`${label}, ${bar.label}`}
              >
                {pieces.map((piece) => {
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
                          left: leftOf(i, at),
                          width: barWidth,
                          ...target,
                          "--top": `${top - target.top}px`,
                          "--height": `${height}px`,
                          "--color": color,
                          "--gap": `${height < LEAST_PIECE - 1 ? 0 : GAP}px`,
                        } as CSSProperties
                      }
                      aria-label={`${row.label}, ${bar.label}, ${inHome(amount)}`}
                      {...place}
                      onClick={() => onOpen(row, bar)}
                      onFocus={(e) => {
                        place.onFocus();
                        const button = e.currentTarget;
                        // Once it's scrolled into view, because scrolling hides the tooltip.
                        requestAnimationFrame(() => {
                          if (!button.matches(":focus-visible")) return;
                          const box = button.getBoundingClientRect();
                          show({ x: box.right, y: box.top + top - target.top, content });
                        });
                      }}
                      onBlur={hide}
                      onMouseMove={(e) => show({ x: e.clientX, y: e.clientY, content })}
                      onMouseLeave={hide}
                    />
                  );
                })}
              </fieldset>
            )),
          )}
        </div>
      </div>
      {tip}
    </>
  );
}
