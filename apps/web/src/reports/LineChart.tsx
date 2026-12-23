import type { Currency } from "../lib/money";
import { Chart, periodLabels, type Readout } from "./Chart";
import { heightIn, scaleFor } from "./scale";

interface Props {
  label: string;
  home: Currency;
  // "2026-12"
  months: string[];
  values: number[];
  readoutOf: (index: number) => Readout;
}

export function LineChart({ label, home, months, values, readoutOf }: Props) {
  const scale = scaleFor(values, { fromZero: false });
  const placeOf = (i: number) => (values.length > 1 ? i / (values.length - 1) : 0.5);
  const topOf = (value: number) => (1 - heightIn(scale, value)) * 100;
  const points = values.map((value, i) => `${placeOf(i) * 100},${topOf(value)}`);
  return (
    <Chart
      label={label}
      scale={scale}
      home={home}
      count={values.length}
      placeOf={placeOf}
      labelOf={periodLabels(months)}
      readoutOf={readoutOf}
    >
      {(active) => {
        const dot = active ?? values.length - 1;
        return (
          <>
            {active !== null && (
              <div className="chart-cross" style={{ left: `${placeOf(active) * 100}%` }} />
            )}
            <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
              <polyline points={points.join(" ")} vectorEffect="non-scaling-stroke" />
            </svg>
            <span
              className="chart-dot"
              style={{ left: `${placeOf(dot) * 100}%`, top: `${topOf(values[dot] ?? 0)}%` }}
            />
          </>
        );
      }}
    </Chart>
  );
}
