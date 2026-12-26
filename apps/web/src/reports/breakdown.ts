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

// Without signs, so that a month of refunds doesn't hide what was spent in the others.
const sizeOf = ({ cells }: PivotRow) =>
  [...cells.values()].reduce((sum, amount) => sum + Math.abs(amount), 0);

function bySize(rows: readonly PivotRow[]): { row: PivotRow; size: number }[] {
  return rows.map((row) => ({ row, size: sizeOf(row) })).sort((a, b) => b.size - a.size);
}

// `everything` is the section with all months and categories, and `shown` with only the chosen ones.
// Colours go by everything, so that a category keeps its own when others are filtered out.
export function segmentsOf(
  flow: Flow,
  everything: PivotRow | undefined,
  shown: PivotRow | undefined,
): Segment[] {
  const ranked = bySize(shown?.rows ?? []).filter(({ size }) => size);
  const least = ranked.reduce((sum, { size }) => sum + size, 0) * LEAST_SHARE;
  const named = ranked.slice(0, COLORS.length).filter(({ size }) => size >= least);
  const small = ranked.slice(named.length).map(({ row }) => row);

  const usual = bySize(everything?.rows ?? []).map(({ row }) => row.id);
  const placeOf = ({ id }: PivotRow) => usual.indexOf(id);
  const own = new Set(named.map(({ row }) => placeOf(row)));
  const free = COLORS.filter((_, i) => !own.has(i));
  const segments = named
    .map(({ row }) => row)
    .sort((a, b) => placeOf(a) - placeOf(b))
    .map((row): Segment => {
      const color = COLORS[placeOf(row)] ?? free.shift() ?? OTHER_COLOR;
      return { row, color, isOther: false };
    })
    .sort((a, b) => COLORS.indexOf(a.color) - COLORS.indexOf(b.color));

  const [only] = small;
  if (only && small.length === 1) segments.push({ row: only, color: OTHER_COLOR, isOther: false });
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
