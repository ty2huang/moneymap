import type { NetWorth, ReportCell } from "@moneymap/client/data/reports";
import { isIn, START } from "../lists/period";

export interface Trend {
  values: readonly number[];
  change: number;
  // The first month, such as "2026-05".
  since: string;
}

// How net worth got to what it is. Null while there's nothing to compare with.
export function trendOf(
  { points }: NetWorth,
  startFrom: string | null,
  today?: string,
): Trend | null {
  const shown = points.filter(({ date }) => isIn(date, START, startFrom, today));
  const [first] = shown;
  const last = shown.at(-1);
  if (!first || !last || first === last) return null;
  return {
    values: shown.map(({ totals }) => totals.netWorth),
    change: last.totals.netWorth - first.totals.netWorth,
    since: first.date.slice(0, 7),
  };
}

export interface Flows {
  cameIn: number;
  wentOut: number;
}

export function flowsIn(month: string, cells: readonly ReportCell[]): Flows {
  const flows = { cameIn: 0, wentOut: 0 };
  for (const { month: on, section, amount } of cells) {
    if (on !== month) continue;
    if (section === "income") flows.cameIn += amount;
    else flows.wentOut += amount;
  }
  return flows;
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
