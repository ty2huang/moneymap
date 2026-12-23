import type { AssetType } from "../data/model";
import type { NetWorth, Totals } from "../data/reports";
import { assetsOf, owedOf } from "../data/totals";
import { dayNumber, fmtDate, todayISO } from "../lib/dates";
import { includesMonth, type Months } from "../sheet/months";

export type Point = NetWorth["points"][number];

const assetsIn =
  (...types: AssetType[]) =>
  ({ assets }: Totals) =>
    assets.reduce((sum, { type, value }) => sum + (types.includes(type) ? value : 0), 0);

export interface Part {
  label: string;
  // For phones.
  short: string;
  of: (totals: Totals) => number;
  color: string;
}

export const OWNED: Part[] = [
  { label: "Cash & deposits", short: "Cash", of: (t) => t.cash, color: "var(--series-1)" },
  {
    label: "Investments",
    short: "Investments",
    of: (t) => t.investments,
    color: "var(--series-2)",
  },
  {
    label: "Real estate",
    short: "Real estate",
    of: assetsIn("realEstate"),
    color: "var(--series-3)",
  },
  { label: "Vehicles", short: "Vehicles", of: assetsIn("vehicle"), color: "var(--series-4)" },
  {
    label: "Valuables & other",
    short: "Valuables",
    of: assetsIn("valuables", "business", "other"),
    color: "var(--series-5)",
  },
];
export const OWED: Part[] = [
  {
    label: "Credit cards",
    short: "Credit cards",
    of: (t) => t.creditCards,
    color: "var(--series-7)",
  },
  {
    label: "Loans & lines of credit",
    short: "Loans",
    of: (t) => t.loans,
    color: "var(--series-8)",
  },
];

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

export interface Step {
  part: Part;
  isOwed: boolean;
  from: number;
  to: number;
  // What it did to net worth. Paying down what's owed adds to it.
  change: number;
}

const LEAST_CHANGE = 50;

// The parts that changed by enough to show in whole dollars.
export const stepsBetween = (a: Totals, b: Totals): Step[] =>
  [...OWNED, ...OWED]
    .map((part): Step => {
      const [from, to] = [part.of(a), part.of(b)];
      const isOwed = OWED.includes(part);
      return { part, isOwed, from, to, change: isOwed ? from - to : to - from };
    })
    .filter(({ change }) => Math.abs(change) >= LEAST_CHANGE);
