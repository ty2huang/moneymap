import type { CategoryBook } from "../categories/book";
import type { Account } from "../data/model";
import type { ReportCell, ReportMode, Section } from "../data/reports";

export interface Line {
  id: string;
  label: string;
  // One for each period.
  amounts: number[];
  total: number;
  parts: Line[];
}
export interface StatementSection extends Line {
  section: Section;
}
export interface Statement {
  // "2026-12" or "2026".
  periods: string[];
  sections: StatementSection[];
  income: Line;
  // Everything but the income.
  spent: Line;
  // The income minus the rest.
  net: Line;
}

const LABELS: Record<Section, string> = {
  income: "Income",
  expenses: "Expenses",
  loanInterest: "Loan interest",
  transferFees: "Transfer fees",
  tradingFees: "Trading fees",
  loanPayments: "Loan payments",
  stockTrades: "Bought and sold shares",
};
export const SECTIONS_OF: Record<ReportMode, Section[]> = {
  net: ["income", "expenses", "loanInterest", "transferFees", "tradingFees"],
  cashflow: ["income", "expenses", "loanPayments", "transferFees", "stockTrades"],
};
const NOTHING = "none";

export interface StatementOptions {
  mode: ReportMode;
  // In order.
  months: readonly string[];
  isYearly: boolean;
  book: CategoryBook;
  accounts: ReadonlyMap<string, Account>;
  hiddenIds: ReadonlySet<string>;
}

export function makeStatement(cells: readonly ReportCell[], options: StatementOptions): Statement {
  const { mode, months, isYearly, book, accounts, hiddenIds } = options;
  const periodOf = (month: string) => (isYearly ? month.slice(0, 4) : month);
  const periods = [...new Set(months.map(periodOf))];
  const column = new Map(periods.map((period, i) => [period, i]));
  const wanted = new Set(months);

  const line = (id: string, label: string): Line => ({
    id,
    label,
    amounts: periods.map(() => 0),
    total: 0,
    parts: [],
  });
  function add(to: Line, month: string, amount: number) {
    const i = column.get(periodOf(month)) ?? 0;
    to.amounts[i] = (to.amounts[i] ?? 0) + amount;
    to.total += amount;
  }
  function partOf(whole: Line, id: string, label: string): Line {
    const found = whole.parts.find((part) => part.id === id);
    if (found) return found;
    const part = line(id, label);
    whole.parts.push(part);
    return part;
  }
  const isHidden = (id: string | null) =>
    [id, book.categoryOf(id)?.id].some((x) => x && hiddenIds.has(x));

  const sections = SECTIONS_OF[mode].map(
    (section): StatementSection => ({ ...line(section, LABELS[section]), section }),
  );
  const income = line("income", mode === "net" ? "Income" : "Money in");
  const spent = line("spent", mode === "net" ? "Spent" : "Money out");
  const net = line("net", "Left over");
  for (const { month, section, categoryId, accountId, amount } of cells) {
    const whole = sections.find((x) => x.section === section);
    if (!whole || !wanted.has(month) || isHidden(categoryId)) continue;
    const isIncome = section === "income";
    add(whole, month, amount);
    add(isIncome ? income : spent, month, amount);
    add(net, month, isIncome ? amount : -amount);
    if (isIncome || section === "expenses") {
      const category = book.categoryOf(categoryId);
      const own = partOf(whole, category?.id ?? NOTHING, category?.name ?? "Uncategorized");
      add(own, month, amount);
      if (category) {
        const sub = book.subOf(categoryId);
        add(partOf(own, sub?.id ?? NOTHING, sub?.name ?? "No subcategory"), month, amount);
      }
    } else {
      const account = accountId ? accounts.get(accountId) : undefined;
      add(
        partOf(whole, account?.id ?? NOTHING, account?.name ?? "Outside MoneyMap"),
        month,
        amount,
      );
    }
  }
  for (const { parts, section } of sections) {
    const isByCategory = section === "income" || section === "expenses";
    const place = (part: Line) =>
      part.id === NOTHING ? Number.MAX_SAFE_INTEGER : isByCategory ? book.placeOf(part.id) : 0;
    const inOrder = (a: Line, b: Line) => place(a) - place(b) || a.label.localeCompare(b.label);
    parts.sort(inOrder);
    for (const part of parts) {
      // A single line for what has no subcategory would only repeat the category.
      if (part.parts.every(({ id }) => id === NOTHING)) part.parts = [];
      part.parts.sort(inOrder);
    }
  }
  return { periods, sections: sections.filter((x) => x.parts.length > 0), income, spent, net };
}
