import type { CategoryBook } from "@moneymap/client/categories/book";
import type { Account, Category, Flow } from "@moneymap/client/data/model";
import type { ReportCell, ReportMode, Section } from "@moneymap/client/data/reports";
import { groupBy } from "@moneymap/client/lib/groupBy";
import { chooseMonths, type Months, monthText, monthYearText } from "@moneymap/client/lib/months";
import { BLANK } from "../sheet/filters";
import type { Filters } from "../sheet/types";

// The page with the rows behind an amount, and the filters that leave only those.
export interface Drill {
  page: "/transactions" | "/transfers" | "/investments";
  filters: Filters;
}

export interface PivotRow {
  id: string;
  label: string;
  level: "section" | "category" | "sub";
  // By month, with only those that have an amount.
  cells: ReadonlyMap<string, number>;
  rows: PivotRow[];
  drill: Drill | null;
}

export interface Pivot {
  sections: PivotRow[];
  net: PivotRow;
}

interface Records {
  book: CategoryBook;
  accounts: ReadonlyMap<string, Account>;
}

type Level = PivotRow["level"];
const makeRow = (
  id: string,
  label: string,
  level: Level,
  rows: PivotRow[],
  drill: Drill | null = null,
): PivotRow => ({ id, label, level, rows, drill, cells: sumOf(rows.map(({ cells }) => cells)) });

function sumOf(all: ReadonlyMap<string, number>[]): ReadonlyMap<string, number> {
  const sums = new Map<string, number>();
  for (const cells of all) {
    for (const [month, amount] of cells) sums.set(month, (sums.get(month) ?? 0) + amount);
  }
  return sums;
}

const cellsOf = (list: readonly ReportCell[]) =>
  sumOf(list.map(({ month, amount }) => new Map([[month, amount]])));

const FLOWS: Record<Flow, string> = { income: "Income", expense: "Expenses" };

function flowSection(flow: Flow, cells: readonly ReportCell[], { book }: Records): PivotRow {
  const section: Section = flow === "income" ? "income" : "expenses";
  const drill = (filters: Filters = {}): Drill => ({
    page: "/transactions",
    filters: { type: { keys: [flow] }, ...filters },
  });
  const byCategory = groupBy(
    cells.filter((cell) => cell.section === section),
    ({ categoryId }) => book.categoryOf(categoryId),
  );
  const rowOf = (category: Category | undefined, own: readonly ReportCell[]): PivotRow => {
    const id = category?.id ?? `${flow}:blank`;
    const filters = { category: { keys: [category?.id ?? BLANK] } };
    const bySub = groupBy(own, ({ categoryId }) => book.subOf(categoryId));
    const subs = [...bySub].map(
      ([sub, list]): PivotRow => ({
        id: sub?.id ?? `${id}:blank`,
        label: sub?.name ?? "(Blanks)",
        level: "sub",
        cells: cellsOf(list),
        rows: [],
        drill: drill({ ...filters, subcategory: { keys: [sub?.id ?? BLANK] } }),
      }),
    );
    return makeRow(id, category?.name ?? "(Blanks)", "category", subs, drill(filters));
  };
  const place = ({ id }: PivotRow) => (id.endsWith(":blank") ? -1 : book.placeOf(id));
  const inOrder = (a: PivotRow, b: PivotRow) => place(a) - place(b);
  const rows = [...byCategory].map(([category, own]) => rowOf(category, own)).sort(inOrder);
  for (const row of rows) row.rows.sort(inOrder);
  return makeRow(flow, FLOWS[flow], "section", rows, drill());
}

interface AccountGroup {
  section: Section;
  label: string;
  page: Drill["page"];
  // The filter there that finds the account.
  filter: string;
}
const INTEREST: AccountGroup = {
  section: "loanInterest",
  label: "Loan interest",
  page: "/transfers",
  filter: "to",
};
const TRANSFER_FEES: AccountGroup = {
  section: "transferFees",
  label: "Transfer fees",
  page: "/transfers",
  filter: "feePayer",
};
const TRADING_FEES: AccountGroup = {
  section: "tradingFees",
  label: "Trading fees",
  page: "/investments",
  filter: "feePayer",
};
const LOAN_PAYMENTS: AccountGroup = {
  section: "loanPayments",
  label: "Loan payments",
  page: "/transfers",
  filter: "account",
};
const STOCK_TRADES: AccountGroup = {
  section: "stockTrades",
  label: "Stock buys & sales",
  page: "/investments",
  filter: "tradedIn",
};
const ACCOUNT_SECTIONS: Record<ReportMode, { label: string; groups: AccountGroup[] }> = {
  net: { label: "Loan interest & fees", groups: [INTEREST, TRANSFER_FEES, TRADING_FEES] },
  cashflow: {
    label: "Transfers & investments",
    groups: [LOAN_PAYMENTS, STOCK_TRADES, TRANSFER_FEES],
  },
};

function accountSection(
  mode: ReportMode,
  cells: readonly ReportCell[],
  { accounts }: Records,
): PivotRow {
  const { label, groups } = ACCOUNT_SECTIONS[mode];
  const rows = groups.flatMap(({ section, label, page, filter }) => {
    const byAccount = groupBy(
      cells.filter((cell) => cell.section === section),
      ({ accountId }) => accountId ?? BLANK,
    );
    if (!byAccount.size) return [];
    const drill = (keys: string[]): Drill => ({ page, filters: { [filter]: { keys } } });
    const subs = [...byAccount]
      .map(
        ([id, list]): PivotRow => ({
          id: `${section}:${id}`,
          label: accounts.get(id)?.name ?? "Outside MoneyMap",
          level: "sub",
          cells: cellsOf(list),
          rows: [],
          drill: drill([id]),
        }),
      )
      .sort((a, b) => a.label.localeCompare(b.label));
    return [makeRow(section, label, "category", subs, drill([...byAccount.keys()]))];
  });
  return makeRow("accounts", label, "section", rows);
}

// Everything there is.
export const sectionsOf = (
  mode: ReportMode,
  cells: readonly ReportCell[],
  records: Records,
): PivotRow[] => [
  flowSection("income", cells, records),
  flowSection("expense", cells, records),
  accountSection(mode, cells, records),
];

const isBlank = (row: PivotRow) => row.id.endsWith(":blank");

const keysIn = (rows: readonly PivotRow[], column: string) => ({
  [column]: { keys: [...new Set(rows.flatMap((x) => x.drill?.filters[column]?.keys ?? []))] },
});

// The categories and subcategories in them, as transactions have them: one id, whichever it is.
const idsIn = (rows: readonly PivotRow[]): string[] =>
  rows.flatMap(({ drill, rows }) => {
    const [category = BLANK] = drill?.filters.category?.keys ?? [];
    const own = drill?.filters.subcategory?.keys;
    const subs = own ?? rows.flatMap((sub) => sub.drill?.filters.subcategory?.keys ?? []);
    return subs.length ? subs.map((id) => id || category) : [category];
  });

// All the transactions of these categories. If one has a subcategory left out, it takes the ids of
// each, because the category and the subcategory are filtered separately: no subcategory in one
// category would be no subcategory in any of them.
function filtersOf(rows: readonly PivotRow[]): Filters {
  const isCut = rows.some(({ drill }) => drill?.filters.subcategory);
  return isCut ? { categoryId: { keys: idsIn(rows) } } : keysIn(rows, "category");
}

// What its amounts open leaves the hidden rows out too.
function withoutHidden(row: PivotRow, hiddenIds: ReadonlySet<string>): PivotRow {
  const { id, label, level, drill } = row;
  const rows = row.rows
    .filter((x) => !hiddenIds.has(x.id))
    .map((x) => withoutHidden(x, hiddenIds))
    .filter(({ cells }) => cells.size);
  const isCut = rows.some((x) => !row.rows.includes(x));
  if (rows.length === row.rows.length && !isCut) return row;
  const filters: Filters = {
    ...drill?.filters,
    ...(level === "category" && keysIn(rows, "subcategory")),
    ...(level === "section" && filtersOf(rows)),
  };
  return makeRow(id, label, level, rows, drill && { ...drill, filters });
}

// Categories of one section as one row, which opens the transactions of them all.
export function mergeRows(id: string, label: string, rows: readonly PivotRow[]): PivotRow {
  const [first] = rows;
  const merged = makeRow(id, label, "category", [...rows], first?.drill);
  if (!first?.drill) return merged;
  const { category: _, subcategory: __, ...others } = first.drill.filters;
  return { ...merged, drill: { ...first.drill, filters: { ...others, ...filtersOf(rows) } } };
}

interface Shown {
  months: Months;
  // Categories and subcategories left out.
  hiddenIds: ReadonlySet<string>;
}

export function makePivot(
  sections: readonly PivotRow[],
  { months, hiddenIds }: Shown,
  netLabel: string,
): Pivot {
  const isIn = new Set(months);
  function within(row: PivotRow): PivotRow {
    const rows = row.rows.map(within).filter(({ cells }) => cells.size);
    const [only] = rows;
    // A single row for what has no subcategory would only repeat the category.
    const isLone =
      row.level === "category" && rows.length === 1 && only !== undefined && isBlank(only);
    return {
      ...row,
      rows: isLone ? [] : rows,
      cells: new Map([...row.cells].filter(([month]) => isIn.has(month))),
    };
  }
  const shown = sections
    .map((section) => within(withoutHidden(section, hiddenIds)))
    .filter(({ cells }) => cells.size);
  const signed = shown.map(({ id, cells }) =>
    id === "income" ? cells : new Map([...cells].map(([month, amount]) => [month, -amount])),
  );
  return {
    sections: shown,
    net: { ...makeRow("net", netLabel, "section", []), cells: sumOf(signed) },
  };
}

// A month or more that amounts are added up over.
export interface Period {
  id: string;
  label: string;
  months: Months;
}
export interface PivotColumn extends Period {
  kind: "month" | "firstMonth" | "total" | "latestTotal" | "grandTotal";
}
export interface PivotYear {
  year: string;
  isOpen: boolean;
  columns: PivotColumn[];
}

// Each open year has a column for every month, then its total. A single month is its own total, so
// it's one column, without years.
export function columnsOf(
  months: Months,
  isYearOpen: (year: string, isLatest: boolean) => boolean,
): { years: PivotYear[]; columns: PivotColumn[] } {
  const [only] = months;
  if (only && months.length === 1) {
    return {
      years: [],
      columns: [{ id: only, label: monthYearText(only), months, kind: "total" }],
    };
  }
  const byYear = [...groupBy(months, (month) => month.slice(0, 4))];
  const years = byYear.map(([year, own], i): PivotYear => {
    const isLatest = i === byYear.length - 1;
    const isOpen = isYearOpen(year, isLatest);
    const ofMonths = own.map(
      (month, at): PivotColumn => ({
        id: month,
        label: monthText(month),
        months: [month],
        kind: at ? "month" : "firstMonth",
      }),
    );
    const total: PivotColumn = {
      id: year,
      label: "Total",
      months: own,
      kind: isLatest ? "latestTotal" : "total",
    };
    return { year, isOpen, columns: isOpen ? [...ofMonths, total] : [total] };
  });
  const grand: PivotColumn = { id: "all", label: "Grand total", months, kind: "grandTotal" };
  return {
    years,
    columns: [...years.flatMap(({ columns }) => columns), ...(years.length > 1 ? [grand] : [])],
  };
}

// Null if there's nothing in those months.
export function amountIn({ cells }: PivotRow, { months }: Period): number | null {
  const own = months.flatMap((month) => cells.get(month) ?? []);
  return own.length ? own.reduce((sum, amount) => sum + amount, 0) : null;
}

// Also when they come to zero together, such as something bought in one month and refunded in another.
export const hasAmounts = (row: PivotRow, period: Period): boolean =>
  period.months.some((month) => row.cells.get(month)) ||
  row.rows.some((part) => hasAmounts(part, period));

export function filtersBehind({ drill, cells }: PivotRow, { months }: Period): Filters {
  if (!drill) return {};
  // Loan interest opens all payments to the loan, so there it's only the months with interest.
  const own = drill.page === "/transactions" ? months : months.filter((month) => cells.has(month));
  return { date: { months: chooseMonths(own) }, ...drill.filters };
}
