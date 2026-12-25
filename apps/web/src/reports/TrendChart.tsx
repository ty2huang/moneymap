import type { Totals } from "@moneymap/client/data/reports";
import { fmtDate } from "@moneymap/client/lib/dates";
import { type Currency, compactMoney, money } from "@moneymap/client/lib/money";
import { type MouseEvent, useState } from "react";
import { useKeptState } from "../app/useKeptState";
import { usePointerTip } from "../ui/usePointerTip";
import { useWidth } from "../ui/useWidth";
import { dayOf, isToday, type Point, whenOf } from "./netWorth";
import { scaleOf, ticksFor } from "./scale";

interface Line {
  label: string;
  of: (totals: Totals) => number;
  color: string;
  // In the tooltip, which is dark.
  tipColor?: string;
}

const LINES: Line[] = [
  { label: "Net worth", of: (t) => t.netWorth, color: "var(--text)", tipColor: "#fff" },
  { label: "Investments", of: (t) => t.investments, color: "var(--series-2)" },
  { label: "Cash available", of: (t) => t.cash, color: "var(--series-1)" },
];

const NARROW = 480;
const LABEL_SPACE = 46;
const TOP = 12;
const RIGHT = 14;

interface Props {
  points: Point[];
  home: Currency;
}

export function TrendChart({ points, home }: Props) {
  const [labels, setLabels] = useKeptState<string[] | null>("netWorth.lines", null);
  const lines = LINES.filter(({ label }) => !labels || labels.includes(label));
  const [ref, width] = useWidth();

  function pick(label: string, isAdding: boolean) {
    const shown = lines.map((line) => line.label);
    const isOn = shown.includes(label);
    let next = [label];
    if (isAdding && isOn) next = shown.length > 1 ? shown.filter((x) => x !== label) : shown;
    else if (isAdding) next = [...shown, label];
    else if (isOn && shown.length === 1) next = LINES.map((line) => line.label);
    setLabels(next.length === LINES.length ? null : next);
  }

  return (
    <>
      <ul className="nw-legend" aria-label="Lines shown">
        {LINES.map((line) => (
          <li key={line.label}>
            <button
              type="button"
              className="nw-pick"
              aria-pressed={lines.includes(line)}
              title="Ctrl, Shift or ⌘ and click to add it or take it away"
              onClick={(e) => pick(line.label, e.ctrlKey || e.metaKey || e.shiftKey)}
            >
              <span
                className="nw-key"
                style={lines.includes(line) ? { background: line.color } : undefined}
              />
              {line.label}
            </button>
          </li>
        ))}
        {labels && (
          <li>
            <button type="button" className="link nw-all" onClick={() => setLabels(null)}>
              Show all
            </button>
          </li>
        )}
      </ul>
      <div className="nw-chart" ref={ref}>
        {width > 0 && <Plot points={points} home={home} lines={lines} width={width} />}
      </div>
    </>
  );
}

// The months that have room for their name, counted from the latest, which always has one.
function labelledOf(xs: readonly number[]): number[] {
  const labelled: number[] = [];
  let last = Number.POSITIVE_INFINITY;
  for (let i = xs.length - 1; i >= 0; i--) {
    const x = xs[i] ?? 0;
    if (last - x < LABEL_SPACE) continue;
    labelled.unshift(i);
    last = x;
  }
  return labelled;
}

function Plot({ points, home, lines, width }: Props & { lines: Line[]; width: number }) {
  const [chosen, setChosen] = useState<number | null>(null);
  const { tip, show, hide } = usePointerTip();
  const active = chosen !== null && chosen < points.length ? chosen : null;
  const [first, last] = [points[0], points.at(-1)];
  if (!first || !last) return null;

  const isNarrow = width < NARROW;
  const left = isNarrow ? 46 : 58;
  const bottom = TOP + (isNarrow ? 220 : 280);
  const height = bottom + 34;
  const xOf = scaleOf(dayOf(first), dayOf(last), left, width - RIGHT);
  const xs = points.map((point) => xOf(dayOf(point)));
  const values = points.flatMap(({ totals }) => lines.map(({ of }) => of(totals)));
  const ticks = ticksFor(Math.min(0, ...values), Math.max(0, ...values) * 1.04, 5);
  const yOf = scaleOf(ticks[0] ?? 0, ticks.at(-1) ?? 0, bottom, TOP);
  const labelled = labelledOf(xs);

  const textOf = (i: number) => {
    const point = points[i] ?? last;
    const amounts = lines.map(
      ({ label, of }) => `${label} ${money(of(point.totals), home, { whole: true })}`,
    );
    return [whenOf(point), ...amounts].join(", ");
  };
  const tipOf = (point: Point) => (
    <>
      <strong>{whenOf(point)}</strong>
      {lines.map(({ label, of, color, tipColor = color }) => (
        <span key={label} className="tip-line">
          <i className="is-line" style={{ background: tipColor }} />
          {label}
          <b>{money(of(point.totals), home, { whole: true })}</b>
        </span>
      ))}
    </>
  );
  const choose = (i: number, x: number, y: number) => {
    setChosen(i);
    show({ x, y, content: tipOf(points[i] ?? last) });
  };
  function follow(e: MouseEvent<HTMLElement>) {
    const at = e.clientX - e.currentTarget.getBoundingClientRect().left;
    const gap = (i: number) => Math.abs((xs[i] ?? 0) - at);
    choose(
      xs.reduce((best, _, i) => (gap(i) < gap(best) ? i : best), 0),
      e.clientX,
      e.clientY,
    );
  }
  function chooseByKey(input: HTMLElement, i: number) {
    const box = input.getBoundingClientRect();
    choose(i, box.left + (xs[i] ?? 0), box.top + bottom / 2);
  }
  function leave() {
    setChosen(null);
    hide();
  }

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: the slider inside does the same by keyboard
    <div className="nw-plot" onMouseMove={follow} onMouseLeave={leave}>
      <svg className="nw-svg" width={width} height={height} aria-hidden="true">
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              className={tick === 0 ? "nw-zero" : "nw-grid"}
              x1={left}
              x2={width - RIGHT}
              y1={yOf(tick)}
              y2={yOf(tick)}
            />
            <text x={left - 8} y={yOf(tick) + 4} textAnchor="end">
              {compactMoney(tick, home)}
            </text>
          </g>
        ))}
        {lines.map(({ label, of, color }) => (
          <polyline
            key={label}
            className="nw-line"
            stroke={color}
            points={points.map(({ totals }, i) => `${xs[i]},${yOf(of(totals))}`).join(" ")}
          />
        ))}
        {labelled.map((i) => {
          const point = points[i] ?? last;
          const hasYear = i === labelled[0] || point.date.slice(5, 7) === "01";
          return (
            <text key={point.date} x={xs[i]} y={bottom + 18} textAnchor="middle">
              {isToday(point) ? "Today" : fmtDate(point.date, { month: "short" })}
              {hasYear && !isToday(point) && (
                <tspan x={xs[i]} dy="14">
                  {point.date.slice(0, 4)}
                </tspan>
              )}
            </text>
          );
        })}
        {active !== null && (
          <>
            <line className="nw-guide" x1={xs[active]} x2={xs[active]} y1={TOP} y2={bottom} />
            {lines.map(({ label, of, color }) => (
              <circle
                key={label}
                className="nw-dot"
                cx={xs[active]}
                cy={yOf(of(points[active]?.totals ?? last.totals))}
                r={4}
                fill={color}
              />
            ))}
          </>
        )}
      </svg>
      <input
        type="range"
        className="nw-keys"
        aria-label="Net worth, investments and cash available at the end of each month"
        min={0}
        max={points.length - 1}
        value={active ?? points.length - 1}
        aria-valuetext={textOf(active ?? points.length - 1)}
        onFocus={(e) => chooseByKey(e.currentTarget, active ?? points.length - 1)}
        onBlur={leave}
        onChange={(e) => chooseByKey(e.currentTarget, Number(e.target.value))}
      />
      {tip}
    </div>
  );
}
