import type { Currency } from "../lib/money";
import { Chart, periodLabels, type Readout } from "./Chart";
import { heightIn, scaleFor } from "./scale";

interface Props {
  label: string;
  home: Currency;
  // "2026" or "2026-12".
  periods: string[];
  series: { label: string; color: string; values: number[] }[];
  readoutOf: (index: number) => Readout;
}

export function ColumnChart({ label, home, periods, series, readoutOf }: Props) {
  const scale = scaleFor(
    series.flatMap((s) => s.values),
    { fromZero: true },
  );
  const zero = heightIn(scale, 0) * 100;
  return (
    <Chart
      label={label}
      scale={scale}
      home={home}
      count={periods.length}
      placeOf={(i) => (i + 0.5) / periods.length}
      labelOf={periodLabels(periods)}
      readoutOf={readoutOf}
      legend={series}
    >
      {(active) => (
        <div className="chart-columns">
          {periods.map((period, i) => (
            <div key={period} className={active !== null && active !== i ? "is-dim" : ""}>
              {series.map(({ label, color, values }) => {
                const height = heightIn(scale, values[i] ?? 0) * 100;
                const isBelow = height < zero;
                return (
                  <span
                    key={label}
                    className={isBelow ? "is-below" : ""}
                    style={{
                      background: color,
                      bottom: `${Math.min(zero, height)}%`,
                      height: `${Math.abs(height - zero)}%`,
                    }}
                  />
                );
              })}
            </div>
          ))}
        </div>
      )}
    </Chart>
  );
}
