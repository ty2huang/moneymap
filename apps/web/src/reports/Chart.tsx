import { type PointerEvent, type ReactNode, useState } from "react";
import { type Currency, money } from "../lib/money";
import { monthText, monthYearText } from "../sheet/months";
import { PHONE, useMedia } from "../ui/media";
import { heightIn, type Scale } from "./scale";

export interface Readout {
  title: string;
  rows: { label: string; value: string; color?: string }[];
}

interface Props {
  label: string;
  scale: Scale;
  home: Currency;
  // In order from left to right.
  count: number;
  // Where the middle of each is, from 0 to 1.
  placeOf: (index: number) => number;
  // The one before it that has a label, so that a year is only said once.
  labelOf: (index: number, before: number | null) => string;
  readoutOf: (index: number) => Readout;
  legend?: { label: string; color: string }[];
  children: (active: number | null) => ReactNode;
}

const MOST_LABELS = 12;
const MOST_ON_PHONE = 4;

function axisTexts(ticks: readonly number[], home: Currency): string[] {
  const isShort = Math.max(...ticks.map(Math.abs)) >= 10_000_00;
  const format = new Intl.NumberFormat(
    "en-US",
    isShort
      ? { notation: "compact", maximumFractionDigits: 5 }
      : { minimumFractionDigits: ticks.every((cents) => cents % 100 === 0) ? 0 : 2 },
  );
  const symbol = money(0, home).replace("0.00", "");
  return ticks.map((cents) => {
    const text = `${symbol}${format.format(Math.abs(cents) / 100)}`;
    return cents < 0 ? `−${text}` : text;
  });
}

export function Chart(props: Props) {
  const { label, scale, home, count, placeOf, labelOf, readoutOf, legend, children } = props;
  const isPhone = useMedia(PHONE);
  const [chosen, setChosen] = useState<number | null>(null);
  // There can be fewer now than when it was chosen.
  const active = chosen !== null && chosen < count ? chosen : null;
  const tickTexts = axisTexts(scale.ticks, home);
  const all = Array.from({ length: count }, (_, i) => i);
  const every = Math.ceil(count / (isPhone ? MOST_ON_PHONE : MOST_LABELS));
  // Counted from the latest, so that one always has a label.
  const labelled = all.filter((i) => (count - 1 - i) % every === 0);
  const readout = active === null ? null : readoutOf(active);

  function choose(e: PointerEvent<HTMLDivElement>) {
    const { left, width } = e.currentTarget.getBoundingClientRect();
    const at = (e.clientX - left) / width;
    const nearest = all.reduce((a, b) =>
      Math.abs(placeOf(b) - at) < Math.abs(placeOf(a) - at) ? b : a,
    );
    setChosen(nearest);
  }

  return (
    <figure className="chart" aria-label={label}>
      {legend && (
        <figcaption className="chart-legend">
          {legend.map((item) => (
            <span key={item.label}>
              <i style={{ background: item.color }} />
              {item.label}
            </span>
          ))}
        </figcaption>
      )}
      <div className="chart-body">
        <div className="chart-ticks" aria-hidden="true">
          {scale.ticks.map((tick, i) => (
            <span key={tick} style={{ bottom: `${heightIn(scale, tick) * 100}%` }}>
              {tickTexts[i]}
            </span>
          ))}
        </div>
        <div
          className="chart-plot"
          onPointerMove={choose}
          onPointerDown={choose}
          onPointerLeave={(e) => {
            // A finger always leaves, and its readout should stay to be read.
            if (e.pointerType === "mouse") setChosen(null);
          }}
        >
          {scale.ticks.map((tick) => (
            <div
              key={tick}
              className={`chart-line ${tick === 0 ? "is-zero" : ""}`}
              style={{ bottom: `${heightIn(scale, tick) * 100}%` }}
            />
          ))}
          {children(active)}
          <input
            type="range"
            className="chart-keys"
            aria-label={label}
            min={0}
            max={count - 1}
            value={active ?? count - 1}
            aria-valuetext={spoken(readoutOf(active ?? count - 1))}
            onFocus={() => setChosen((now) => now ?? count - 1)}
            onBlur={() => setChosen(null)}
            onChange={(e) => setChosen(Number(e.target.value))}
          />
          {readout && active !== null && (
            <div
              className={`chart-readout ${placeOf(active) > 0.5 ? "is-left" : ""}`}
              style={{ left: `${placeOf(active) * 100}%` }}
              aria-hidden="true"
            >
              <div>{readout.title}</div>
              {readout.rows.map((row) => (
                <p key={row.label}>
                  {row.color && <i style={{ background: row.color }} />}
                  <strong>{row.value}</strong>
                  <span>{row.label}</span>
                </p>
              ))}
            </div>
          )}
        </div>
        <div className="chart-labels" aria-hidden="true">
          {labelled.map((i, at) => (
            <span key={i} style={{ left: `${placeOf(i) * 100}%` }}>
              {labelOf(i, labelled[at - 1] ?? null)}
            </span>
          ))}
        </div>
      </div>
    </figure>
  );
}

const spoken = ({ title, rows }: Readout) =>
  [title, ...rows.map((row) => `${row.label} ${row.value}`)].join(", ");

// For a chart of years or months, such as "2026" or "2026-12".
export const periodLabels = (periods: readonly string[]) => (i: number, before: number | null) => {
  const period = periods[i] ?? "";
  if (period.length === 4) return period;
  const isSameYear = before !== null && periods[before]?.slice(0, 4) === period.slice(0, 4);
  return isSameYear ? monthText(period) : monthYearText(period);
};
