import type { Flow } from "@moneymap/client/data/model";
import type { ReportMode } from "@moneymap/client/data/reports";
import { BLANK } from "@moneymap/client/lib/filters";
import { type Months, monthsOf } from "@moneymap/client/lib/months";
import { type BarUnit, barsOf } from "@moneymap/client/reports/breakdown";
import { type Point, pointsIn } from "@moneymap/client/reports/netWorth";
import { amountIn, type Period, type Pivot, type PivotRow } from "@moneymap/client/reports/pivot";
import { ALL, type Period as Dates, isIn, periodText, START } from "../lists/period";
import { type ListView, wholeListView } from "../lists/view";
import { NO_CATEGORY, type TransactionView, wholeView } from "../transactions/view";

export interface IncomeExpensesView {
  mode: ReportMode;
  dates: Dates;
}
export const startIncomeExpenses: IncomeExpensesView = { mode: "net", dates: null };

export interface NetWorthView {
  unit: BarUnit;
  dates: Dates;
}
export const startNetWorth: NetWorthView = { unit: "months", dates: null };

export const monthsShown = (
  dates: readonly string[],
  period: string,
  startFrom: string | null,
  today?: string,
): Months => monthsOf(dates).filter((month) => isIn(month, period, startFrom, today));

export const pointsShown = (
  points: readonly Point[],
  period: string,
  startFrom: string | null,
  today?: string,
): Point[] => {
  const dates = points.map(({ date }) => date);
  return pointsIn(points, period === ALL ? null : monthsShown(dates, period, startFrom, today));
};

// Such as "Net for 2026" or "Net since Sep 2025".
export function titleFor(
  what: string,
  period: string,
  startFrom: string | null,
  today?: string,
): string {
  if (period === ALL) return `${what}, all dates`;
  const text = periodText(period, startFrom, today);
  if (period === START) return `${what} since ${text.replace(/^Since /, "")}`;
  return `${what} for ${text.replace(/^(This|Last) /, (word) => word.toLowerCase())}`;
}

// More than these would be too thin to tap.
const MOST_MONTHS = 24;
export const flowBars = (months: Months): Period[] =>
  barsOf(months, months.length > MOST_MONTHS ? "years" : "months");

const spentIn = (pivot: Pivot) => pivot.sections.filter(({ id }) => id !== "income");

export function flowsIn(pivot: Pivot, period: Period): { cameIn: number; wentOut: number } {
  const sum = (rows: readonly PivotRow[]) =>
    rows.reduce((all, row) => all + (amountIn(row, period) ?? 0), 0);
  return {
    cameIn: sum(pivot.sections.filter(({ id }) => id === "income")),
    wentOut: sum(spentIn(pivot)),
  };
}

export interface Line {
  row: PivotRow;
  amount: number;
  lines: Line[];
}

function linesOf(rows: readonly PivotRow[], period: Period): Line[] {
  return rows
    .flatMap((row) => {
      const amount = amountIn(row, period);
      return amount === null ? [] : [{ row, amount, lines: linesOf(row.rows, period) }];
    })
    .sort((a, b) => b.amount - a.amount);
}

// Highest first. What isn't in a category, such as fees, is one line among them.
export const linesFor = (pivot: Pivot, flow: Flow, period: Period): Line[] =>
  linesOf(
    flow === "income"
      ? pivot.sections.filter(({ id }) => id === "income").flatMap(({ rows }) => rows)
      : spentIn(pivot).flatMap((section) => (section.id === "expense" ? section.rows : [section])),
    period,
  );

export type Behind =
  | { page: "transactions"; view: TransactionView }
  | { page: "transfers" | "investments"; view: ListView };

// The list with what's behind an amount, still with all dates. Null if its filters can't show only that.
export function behind({ drill }: PivotRow): Behind | null {
  if (!drill) return null;
  const { page, filters } = drill;
  if (page !== "/transactions") {
    const [[filter, { keys: accountIds = [] }] = ["", {}]] = Object.entries(filters);
    const [only = null, ...others] = accountIds;
    const isOneAccount = filter === "account" && !others.length;
    return {
      page: page === "/transfers" ? "transfers" : "investments",
      view: {
        ...wholeListView,
        ...(isOneAccount ? { accountId: only } : { part: { filter, accountIds } }),
      },
    };
  }
  const { category, subcategory, type } = filters;
  const [categoryId, ...others] = subcategory?.keys ?? category?.keys ?? [];
  if (categoryId === undefined || others.length || (subcategory && categoryId === BLANK)) {
    return null;
  }
  return {
    page: "transactions",
    view: {
      ...wholeView,
      type: (type?.keys?.[0] as Flow | undefined) ?? null,
      categoryId: categoryId === BLANK ? NO_CATEGORY : categoryId,
    },
  };
}

const yearOf = ({ date }: Point) => date.slice(0, 4);

// The end of each year, with the first point and the last.
export const yearEnds = (points: readonly Point[]): Point[] =>
  points.filter((point, i) => {
    const next = points[i + 1];
    return !i || !next || yearOf(next) !== yearOf(point);
  });
