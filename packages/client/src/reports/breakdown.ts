import type { Flow } from "../data/model";
import { groupBy } from "../lib/groupBy";
import { type Months, monthYearText } from "../lib/months";
import { mergeRows, type Period, type PivotRow } from "./pivot";

// The report's sections: what came in, what was spent, and what else accounts paid.
export type Group = Flow | "accounts";

// None are in two of them, because income and expenses are drawn beside each other. In the order
// that keeps the ones beside each other apart for people with colour blindness.
const COLORS: Record<Group, readonly string[]> = {
  income: [1, 2, 3, 4].map((shade) => `var(--income-${shade})`),
  expense: [1, 2, 7, 5, 4, 8].map((series) => `var(--series-${series})`),
  accounts: [1, 2, 3].map((shade) => `var(--costs-${shade})`),
};
const OTHER_COLOR = "var(--series-other)";

// Below this much of the total, a category would be too thin to see or click.
const LEAST_SHARE = 0.03;

// A category in the chart, or the small ones together. Those are its row's rows then.
export interface Segment {
  row: PivotRow;
  color: string;
  isOther: boolean;
}

// Without signs, so that refunds in one month or subcategory don't hide what was spent in others.
const sizeOf = ({ cells, rows }: PivotRow): number =>
  rows.length
    ? rows.reduce((sum, row) => sum + sizeOf(row), 0)
    : [...cells.values()].reduce((sum, amount) => sum + Math.abs(amount), 0);

function bySize(rows: readonly PivotRow[]): { row: PivotRow; size: number }[] {
  return rows.map((row) => ({ row, size: sizeOf(row) })).sort((a, b) => b.size - a.size);
}

// `everything` is the section with all months and categories, and `shown` with only the chosen ones.
// Colours go by everything, so that a category keeps its own when others are filtered out. Past as
// many as there are colours, they share: the larger one has it if both show.
function rankedSegments(
  colors: readonly string[],
  everything: PivotRow | undefined,
  shown: PivotRow | undefined,
): Segment[] {
  const ranked = bySize(shown?.rows ?? []).filter(({ size }) => size);
  const least = ranked.reduce((sum, { size }) => sum + size, 0) * LEAST_SHARE;
  const large = ranked.slice(0, colors.length).filter(({ size }) => size >= least).length;
  // A single small one has its own name, so it also has its own colour if there's one left.
  const isLone = ranked.length === large + 1;
  const count = isLone ? Math.min(ranked.length, colors.length) : large;
  const rows = ranked.map(({ row }) => row);
  const small = rows.slice(count);

  const usual = bySize(everything?.rows ?? []).map(({ row }) => row.id);
  const placeOf = ({ id }: PivotRow) => usual.indexOf(id);
  const byColor = new Map<string, PivotRow>();
  for (const row of rows.slice(0, count).sort((a, b) => placeOf(a) - placeOf(b))) {
    const own = colors[placeOf(row) % colors.length];
    const color = [own, ...colors].find((x) => x && !byColor.has(x));
    if (color) byColor.set(color, row);
  }
  const segments = colors.flatMap((color): Segment[] => {
    const row = byColor.get(color);
    return row ? [{ row, color, isOther: false }] : [];
  });

  const [only] = small;
  if (only && isLone) segments.push({ row: only, color: OTHER_COLOR, isOther: false });
  else if (only) {
    const row = mergeRows(`${shown?.id}:other`, "Other", small);
    segments.push({ row, color: OTHER_COLOR, isOther: true });
  }
  return segments;
}

// Both are the group's section, as above.
export function segmentsOf(
  group: Group,
  everything: PivotRow | undefined,
  shown: PivotRow | undefined,
): Segment[] {
  if (group !== "accounts") return rankedSegments(COLORS[group], everything, shown);
  // Never merged, because each opens a page of its own.
  return (everything?.rows ?? []).flatMap(({ id }, i): Segment[] => {
    const row = shown?.rows.find((x) => x.id === id);
    return row ? [{ row, color: COLORS.accounts[i] ?? OTHER_COLOR, isOther: false }] : [];
  });
}

// What one category is made of, or itself in its own colour if it has no subcategories.
export function partsOf(
  group: Group,
  everything: PivotRow | undefined,
  shown: PivotRow | undefined,
  color = OTHER_COLOR,
): Segment[] {
  const colors = COLORS[group === "income" ? "income" : "expense"];
  if (!shown || shown.rows.length) return rankedSegments(colors, everything, shown);
  return [{ row: shown, color, isOther: false }];
}

// The small ones each on their own, where there's room for that.
export const withoutOther = (segments: readonly Segment[]): Segment[] =>
  segments.flatMap((segment) =>
    segment.isOther
      ? segment.row.rows.map((row) => ({ ...segment, row, isOther: false }))
      : segment,
  );

export type BarUnit = "months" | "years";

export const yearsIn = (months: Months) => [...groupBy(months, (month) => month.slice(0, 4))];

export const barsOf = (months: Months, unit: BarUnit): Period[] =>
  unit === "years"
    ? yearsIn(months).map(([year, own]) => ({ id: year, label: year, months: own }))
    : months.map((month) => ({ id: month, label: monthYearText(month), months: [month] }));
