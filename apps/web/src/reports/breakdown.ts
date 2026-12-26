import type { Flow } from "@moneymap/client/data/model";
import { groupBy } from "@moneymap/client/lib/groupBy";
import { type Months, monthYearText } from "@moneymap/client/lib/months";
import { mergeRows, type Period, type PivotRow } from "./pivot";

// In the order that keeps the ones beside each other apart for people with colour blindness.
const COLORS = [1, 2, 3, 4, 5, 7, 8].map((series) => `var(--series-${series})`);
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
export function segmentsOf(
  flow: Flow,
  everything: PivotRow | undefined,
  shown: PivotRow | undefined,
): Segment[] {
  const ranked = bySize(shown?.rows ?? []).filter(({ size }) => size);
  const least = ranked.reduce((sum, { size }) => sum + size, 0) * LEAST_SHARE;
  const large = ranked.slice(0, COLORS.length).filter(({ size }) => size >= least).length;
  // A single small one has its own name, so it also has its own colour if there's one left.
  const isLone = ranked.length === large + 1;
  const count = isLone ? Math.min(ranked.length, COLORS.length) : large;
  const rows = ranked.map(({ row }) => row);
  const small = rows.slice(count);

  const usual = bySize(everything?.rows ?? []).map(({ row }) => row.id);
  const placeOf = ({ id }: PivotRow) => usual.indexOf(id);
  const byColor = new Map<string, PivotRow>();
  for (const row of rows.slice(0, count).sort((a, b) => placeOf(a) - placeOf(b))) {
    const own = COLORS[placeOf(row) % COLORS.length];
    const color = [own, ...COLORS].find((x) => x && !byColor.has(x));
    if (color) byColor.set(color, row);
  }
  const segments = COLORS.flatMap((color): Segment[] => {
    const row = byColor.get(color);
    return row ? [{ row, color, isOther: false }] : [];
  });

  const [only] = small;
  if (only && isLone) segments.push({ row: only, color: OTHER_COLOR, isOther: false });
  else if (only) {
    const row = mergeRows(`${flow}:other`, "Other", small);
    segments.push({ row, color: OTHER_COLOR, isOther: true });
  }
  return segments;
}

export type BarUnit = "months" | "years";

export const yearsIn = (months: Months) => [...groupBy(months, (month) => month.slice(0, 4))];

export const barsOf = (months: Months, unit: BarUnit): Period[] =>
  unit === "years"
    ? yearsIn(months).map(([year, own]) => ({ id: year, label: year, months: own }))
    : months.map((month) => ({ id: month, label: monthYearText(month), months: [month] }));
