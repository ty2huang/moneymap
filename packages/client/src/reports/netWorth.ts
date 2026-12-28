import type { NetWorth, Totals } from "../data/reports";
import { assetsOf, OWED, OWNED, owedOf, type Part } from "../data/totals";
import { dayNumber, fmtDate, todayISO } from "../lib/dates";
import { type Currency, compactMoney, money } from "../lib/money";
import { includesMonth, type Months } from "../lib/months";

export type Point = NetWorth["points"][number];

export const FIGURES: { label: string; of: (totals: Totals) => number }[] = [
  { label: "Net worth", of: (t) => t.netWorth },
  { label: "Cash available", of: (t) => t.cash },
  { label: "Investments", of: (t) => t.investments },
  { label: "Property & valuables", of: assetsOf },
  { label: "Loans & credit cards", of: owedOf },
];

export const isToday = ({ date }: Point) => date === todayISO();
export const whenOf = (point: Point) => (isToday(point) ? "Today" : fmtDate(point.date));
export const dayOf = ({ date }: Point) => dayNumber(date);

// Those in the chosen months, after the end of the month before them: what changes are measured
// from.
export function pointsIn(points: readonly Point[], chosen: Months | null): Point[] {
  if (!chosen) return [...points];
  const first = points.findIndex(({ date }) => includesMonth(chosen, date.slice(0, 7)));
  return points.filter(({ date }, i) => i === first - 1 || includesMonth(chosen, date.slice(0, 7)));
}

// The currencies missing from any of them.
export const leftOutOf = (points: readonly Point[]): Currency[] => [
  ...new Set(points.flatMap(({ leftOut }) => leftOut)),
];

// Older servers only send the ends of months.
export const areDaily = (points: readonly Point[]): boolean =>
  points.every((point, i) => {
    const before = points[i - 1];
    return !before || dayOf(point) - dayOf(before) === 1;
  });

// The places of the last point of each month, which is today's in this month.
export const monthEndsIn = (points: readonly Point[]): number[] =>
  points.flatMap(({ date }, i) =>
    points[i + 1]?.date.slice(0, 7) === date.slice(0, 7) ? [] : [i],
  );

// The places to step through without a pointer, where day by day would take too long: the first
// point and the month ends.
export const stopsIn = (points: readonly Point[]): number[] => [
  ...new Set([0, ...monthEndsIn(points)]),
];

export interface Step {
  part: Part;
  isOwed: boolean;
  from: number;
  to: number;
  // What it did to net worth. Paying down what's owed adds to it.
  change: number;
}

// The parts that changed.
export const stepsBetween = (a: Totals, b: Totals): Step[] =>
  [...OWNED, ...OWED]
    .map((part): Step => {
      const [from, to] = [part.of(a), part.of(b)];
      const isOwed = OWED.includes(part);
      return { part, isOwed, from, to, change: isOwed ? from - to : to - from };
    })
    .filter(({ change }) => change !== 0);

// For phones, such as "$520K" and "+$25.4K".
export function brief(cents: number, home: Currency, isChange: boolean): string {
  const size = Math.abs(cents);
  if (size < 1000_00) return money(cents, home, { signed: isChange });
  return `${isChange && cents > 0 ? "+" : ""}${compactMoney(cents, home, size < 100_000_00 ? 1 : 0)}`;
}
