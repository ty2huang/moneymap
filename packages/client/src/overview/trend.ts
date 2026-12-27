import type { NetWorth, Totals } from "../data/reports";
import { dayNumber } from "../lib/dates";
import { monthsOf, startMonthOf } from "../lib/months";
import { pointsIn } from "../reports/netWorth";
import { scaleOf } from "../reports/scale";

export interface Trend {
  // Its last one is today's.
  points: readonly { date: string; worth: number }[];
  // 0 if it's less than what shows in whole dollars.
  change: number;
  // The day that the change is from.
  since: string;
}

// How net worth got to what it is. Null while there's nothing to compare with, and while accounts are left out, because
// money moved to or from those would look like a loss or a gain.
export function trendOf(
  { points, leftOut }: NetWorth,
  // From the balances, which can be newer than the report.
  now: Totals,
  startFrom: string | null,
  today?: string,
): Trend | null {
  if (leftOut.length) return null;
  const start = startFrom && startMonthOf(startFrom, today);
  const months = monthsOf(points.map(({ date }) => date)).filter(
    (month) => !start || month >= start,
  );
  const shown = pointsIn(points, months);
  const [first] = shown;
  const last = shown.at(-1);
  if (!first || !last || first === last) return null;
  const change = now.netWorth - first.totals.netWorth;
  return {
    points: shown.map((point) => ({
      date: point.date,
      worth: point === last ? now.netWorth : point.totals.netWorth,
    })),
    change: Math.abs(change) < 50 ? 0 : change,
    since: first.date,
  };
}

// Points for a line through them, from the left edge to x = width.
export function lineOf(
  points: Trend["points"],
  { width, top, bottom }: { width: number; top: number; bottom: number },
): [x: number, y: number][] {
  const days = points.map(({ date }) => dayNumber(date));
  const worths = points.map(({ worth }) => worth);
  const [least, most] = [Math.min(...worths), Math.max(...worths)];
  const xOf = scaleOf(days[0] ?? 0, days.at(-1) ?? 0, 0, width);
  const yOf = scaleOf(least, most, bottom, top);
  return points.map(({ date, worth }) => [
    xOf(dayNumber(date)),
    // One that never changed goes through the middle.
    least === most ? (top + bottom) / 2 : yOf(worth),
  ]);
}
