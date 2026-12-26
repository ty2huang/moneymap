// Even steps of 1, 2, 2.5 or 5 times a power of ten that cover both ends, about `count` of them.
export function ticksFor(least: number, most: number, count: number): number[] {
  const rough = Math.max((most - least || Math.abs(most)) / count, 1);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5].find((n) => n * power >= rough) ?? 10) * power;
  const first = Math.floor(least / step);
  const last = Math.max(Math.ceil(most / step), first + 1);
  return Array.from({ length: last - first + 1 }, (_, i) => (first + i) * step);
}

// Turns a value between the first two into a place between the last two.
export const scaleOf =
  (least: number, most: number, start: number, end: number) =>
  (value: number): number =>
    start + ((value - least) / (most - least || 1)) * (end - start);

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
