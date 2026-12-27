// Even steps of 1, 2, 2.5 or 5 times a power of ten that cover both ends, about `count` of them.
export function ticksFor(least: number, most: number, count: number): number[] {
  const rough = Math.max((most - least || Math.abs(most)) / count, 1);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5].find((n) => n * power >= rough) ?? 10) * power;
  const first = Math.floor(least / step);
  const last = Math.max(Math.ceil(most / step), first + 1);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

// The least and the most. Unlike Math.min and Math.max, it takes any number of values.
export function rangeOf(values: readonly number[]): [least: number, most: number] {
  let [least, most] = [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY];
  for (const value of values) {
    if (value < least) least = value;
    if (value > most) most = value;
  }
  return [least, most];
}

// Turns a value between the first two into a place between the last two.
export const scaleOf =
  (least: number, most: number, start: number, end: number) =>
  (value: number): number =>
    start + ((value - least) / (most - least || 1)) * (end - start);

// Makes each at least `least` high, and takes what that adds from the higher ones, so that together
// they're still as high. In a short stack it's less, so that the higher ones still stand out.
export function withLeast(heights: readonly number[], least: number): number[] {
  const total = heights.reduce((sum, height) => sum + height, 0);
  const floor = Math.min(least, total / heights.length / 3);
  const raised = heights.map((height) => Math.max(height, floor));
  const added = raised.reduce((sum, height) => sum + height, 0) - total;
  const spare = total + added - floor * heights.length;
  return raised.map((height) => height - (spare ? (added * (height - floor)) / spare : 0));
}

const LABEL_SPACE = 46;

// The months that have room for their name, counted from the latest, which always has one.
export function labelledOf(xs: readonly number[]): number[] {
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
