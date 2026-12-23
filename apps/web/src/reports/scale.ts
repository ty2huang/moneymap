export interface Scale {
  low: number;
  high: number;
  ticks: number[];
}

// Even steps of 1, 2, 2.5 or 5 times a power of ten that go around all the values.
export function scaleFor(values: readonly number[], { fromZero }: { fromZero: boolean }): Scale {
  const known = fromZero || !values.length ? [0, ...values] : values;
  const least = Math.min(...known);
  const most = Math.max(...known);
  // An even line gets some room around it too.
  const spread = most - least || Math.abs(most) || 100_00;
  const rough = Math.max(spread / 4, 1);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5].find((n) => n * power >= rough) ?? 10) * power;
  const first = Math.floor(least / step);
  const last = Math.max(Math.ceil(most / step), first + 1);
  const ticks = Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
  return { low: first * step, high: last * step, ticks };
}

// From 0 at the bottom to 1 at the top.
export const heightIn = ({ low, high }: Scale, value: number) => (value - low) / (high - low);
