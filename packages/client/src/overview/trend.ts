import type { NetWorth } from "../data/reports";
import { monthsOf, startMonthOf } from "../lib/months";
import { pointsIn } from "../reports/netWorth";

export interface Trend {
  values: readonly number[];
  // 0 if it's less than what shows in whole dollars.
  change: number;
  // The day that the change is from.
  since: string;
}

// How net worth got to what it is. Null while there's nothing to compare with.
export function trendOf(
  { points }: NetWorth,
  startFrom: string | null,
  today?: string,
): Trend | null {
  const start = startFrom && startMonthOf(startFrom, today);
  const months = monthsOf(points.map(({ date }) => date)).filter(
    (month) => !start || month >= start,
  );
  const shown = pointsIn(points, months);
  const [first] = shown;
  const last = shown.at(-1);
  if (!first || !last || first === last) return null;
  const change = last.totals.netWorth - first.totals.netWorth;
  return {
    values: shown.map(({ totals }) => totals.netWorth),
    change: Math.abs(change) < 50 ? 0 : change,
    since: first.date,
  };
}

// Points for a line through them, from the left edge to x = width.
export function lineOf(
  values: readonly number[],
  { width, top, bottom }: { width: number; top: number; bottom: number },
): [x: number, y: number][] {
  const least = Math.min(...values);
  const range = Math.max(...values) - least;
  return values.map((value, i) => [
    (i * width) / Math.max(1, values.length - 1),
    // One that never changed goes through the middle.
    range ? bottom - ((value - least) / range) * (bottom - top) : (top + bottom) / 2,
  ]);
}
