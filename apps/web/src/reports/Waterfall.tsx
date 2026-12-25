import { type Currency, compactMoney, money, wholeChange } from "@moneymap/client/lib/money";
import type { MouseEvent, ReactNode } from "react";
import { usePointerTip } from "../ui/usePointerTip";
import { useWidth } from "../ui/useWidth";
import { isToday, type Point, type Step, stepsBetween, whenOf } from "./netWorth";
import { scaleOf, ticksFor } from "./scale";

interface Props {
  from: Point;
  to: Point;
  home: Currency;
}

const NARROW = 480;
const TOP = 26;
const ROW = 40;
const BAR = 20;

export const inSentence = (point: Point) => (isToday(point) ? "today" : whenOf(point));

// How net worth went from one to the other. Its scale starts near the lowest amount and not at
// zero, or the changes would be too small to see. The breaks in the two totals show that.
export function Waterfall({ from, to, home }: Props) {
  const steps = stepsBetween(from.totals, to.totals);
  const [ref, width] = useWidth();
  return (
    <>
      <div className="nw-chart" ref={ref}>
        {width > 0 && <Bars from={from} to={to} home={home} steps={steps} width={width} />}
      </div>
      {/* A table grows past the size of .sr-only itself. */}
      <div className="sr-only">
        <table>
          <caption>
            What changed net worth from {inSentence(from)} to {inSentence(to)}
          </caption>
          <thead>
            <tr>
              <th scope="col">Part</th>
              <th scope="col">Change to net worth</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Net worth, {inSentence(from)}</th>
              <td>{money(from.totals.netWorth, home, { whole: true })}</td>
            </tr>
            {steps.map(({ part, change }) => (
              <tr key={part.label}>
                <th scope="row">{part.label}</th>
                <td>{wholeChange(change, home)}</td>
              </tr>
            ))}
            <tr>
              <th scope="row">Net worth, {inSentence(to)}</th>
              <td>{money(to.totals.netWorth, home, { whole: true })}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </>
  );
}

// For phones, such as "$520K" and "+$25.4K".
function brief(cents: number, home: Currency, isChange: boolean) {
  const size = Math.abs(cents);
  if (size < 1000_00) {
    return isChange ? wholeChange(cents, home) : money(cents, home, { whole: true });
  }
  return `${isChange && cents > 0 ? "+" : ""}${compactMoney(cents, home, size < 100_000_00 ? 1 : 0)}`;
}

function Bars({ from, to, home, steps, width }: Props & { steps: Step[]; width: number }) {
  const { tip, show, hide } = usePointerTip();
  const isNarrow = width < NARROW;
  const left = isNarrow ? 92 : 172;
  const right = width - (isNarrow ? 66 : 96);

  const bars: { step: Step; start: number; end: number }[] = [];
  for (const step of steps) {
    const start = bars.at(-1)?.end ?? from.totals.netWorth;
    bars.push({ step, start, end: start + step.change });
  }
  const values = [from.totals.netWorth, to.totals.netWorth, ...bars.map(({ end }) => end)];
  const [least, most] = [Math.min(...values), Math.max(...values)];
  const spread = most - least || Math.abs(most) * 0.1 || 100;
  const ticks = ticksFor(least - spread * 0.45, most + spread * 0.08, isNarrow ? 3 : 5);
  const xOf = scaleOf(ticks[0] ?? 0, ticks.at(-1) ?? 0, left, right);
  const bottom = TOP + (bars.length + 2) * ROW;
  const topOf = (row: number) => TOP + row * ROW;

  const whole = (cents: number) => money(cents, home, { whole: true });
  const amount = (cents: number, isChange: boolean) => {
    if (isNarrow) return brief(cents, home, isChange);
    return isChange ? wholeChange(cents, home) : whole(cents);
  };
  const follow = (content: ReactNode) => ({
    onMouseMove: (e: MouseEvent) => show({ x: e.clientX, y: e.clientY, content }),
    onMouseLeave: hide,
  });

  const total = (point: Point, row: number) => {
    const y = topOf(row);
    const barY = y + (ROW - BAR) / 2;
    return (
      <g
        key={row}
        className="wf-row"
        {...follow(
          <>
            <strong>Net worth</strong>
            <TipRow label={whenOf(point)} value={whole(point.totals.netWorth)} />
          </>,
        )}
      >
        <rect className="wf-hit" x={0} y={y} width={width} height={ROW} />
        <text className="wf-label is-total" x={0} y={y + ROW / 2 - 3}>
          Net worth
        </text>
        <text x={0} y={y + ROW / 2 + 11}>
          {whenOf(point)}
        </text>
        <rect
          className="wf-bar is-total"
          x={left}
          y={barY}
          width={Math.max(2, xOf(point.totals.netWorth) - left)}
          height={BAR}
          rx={3}
        />
        <path
          className="wf-break"
          d={[9, 14].map((x) => `M${left + x},${barY - 2}l-4,${BAR + 4}`).join("")}
        />
        <text className="wf-value is-total" x={width} y={y + ROW / 2 + 4} textAnchor="end">
          {amount(point.totals.netWorth, false)}
        </text>
      </g>
    );
  };

  return (
    <>
      <svg className="nw-svg" width={width} height={bottom + 4} aria-hidden="true">
        {ticks.map((tick) => (
          <g key={tick}>
            <line className="nw-grid" x1={xOf(tick)} x2={xOf(tick)} y1={TOP - 4} y2={bottom} />
            <text x={xOf(tick)} y={TOP - 10} textAnchor="middle">
              {compactMoney(tick, home)}
            </text>
          </g>
        ))}
        {total(from, 0)}
        {bars.map(({ step, start, end }, i) => {
          const { part, isOwed, change } = step;
          const y = topOf(i + 1);
          const [x0, x1] = [xOf(Math.min(start, end)), xOf(Math.max(start, end))];
          const direction = change > 0 ? "is-up" : "is-down";
          const what = isOwed ? "Owed" : "Value";
          return (
            <g
              key={part.label}
              className="wf-row"
              {...follow(
                <>
                  <strong>{part.label}</strong>
                  <TipRow label={`${what}, ${inSentence(from)}`} value={whole(step.from)} />
                  <TipRow label={`${what}, ${inSentence(to)}`} value={whole(step.to)} />
                  <TipRow label="Net worth" value={wholeChange(change, home)} />
                </>,
              )}
            >
              <rect className="wf-hit" x={0} y={y} width={width} height={ROW} />
              <text className="wf-label" x={0} y={y + ROW / 2 + 4}>
                {isNarrow ? part.short : part.label}
              </text>
              <rect
                className={`wf-bar ${direction}`}
                x={x0}
                y={y + (ROW - BAR) / 2}
                width={Math.max(2, x1 - x0)}
                height={BAR}
                rx={3}
              />
              <text
                className={`wf-value ${direction}`}
                x={width}
                y={y + ROW / 2 + 4}
                textAnchor="end"
              >
                {amount(change, true)}
              </text>
            </g>
          );
        })}
        {total(to, bars.length + 1)}
        {[from.totals.netWorth, ...bars.map(({ end }) => end)].map((value, i) => (
          <line
            key={bars[i]?.step.part.label ?? "end"}
            className="wf-link"
            x1={xOf(value)}
            x2={xOf(value)}
            y1={topOf(i + 1) - (ROW - BAR) / 2}
            y2={topOf(i + 1) + (ROW - BAR) / 2}
          />
        ))}
      </svg>
      {tip}
    </>
  );
}

const TipRow = ({ label, value }: { label: string; value: string }) => (
  <span className="tip-line">
    {label}
    <b>{value}</b>
  </span>
);
