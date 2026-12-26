import {
  BLANK,
  type ColumnFilter,
  type FilterItem,
  type ReportFilters,
} from "@moneymap/client/lib/filters";
import { parseMoney } from "@moneymap/client/lib/money";
import { describeMonths, includesMonth } from "@moneymap/client/lib/months";
import { containsAll } from "@moneymap/client/lib/words";
import type { FilterSpec, NamedFilter, SheetData } from "./types";

function isInRange(cents: number | null, min = "", max = ""): boolean {
  if (cents === null) return false;
  const [from, to] = [parseMoney(min), parseMoney(max)];
  const size = from?.signed || to?.signed ? cents : Math.abs(cents);
  if (from && to && from.cents > to.cents) return size >= to.cents && size <= from.cents;
  return (!from || size >= from.cents) && (!to || size <= to.cents);
}

export function matchesFilter<R>(spec: FilterSpec<R>, filter: ColumnFilter, row: R): boolean {
  if (filter.q && !containsAll(spec.text?.(row) ?? "", filter.q)) return false;
  if (filter.months && !includesMonth(filter.months, spec.date?.(row).slice(0, 7) ?? "")) {
    return false;
  }
  if (filter.keys) {
    const own = spec.keysOf?.(row) ?? [spec.item?.(row)?.key ?? BLANK];
    if (!own.some((key) => filter.keys?.includes(key))) return false;
  }
  return (
    !(filter.min || filter.max) || isInRange(spec.cents?.(row) ?? null, filter.min, filter.max)
  );
}

export const namedFilters = <R>(
  filters: ReportFilters<R>,
  accountName: (id: string) => string,
): NamedFilter<R>[] =>
  Object.entries(filters).map(([key, { label, accountsOf }]) => ({
    key,
    label,
    filter: { keysOf: accountsOf, nameOf: accountName },
  }));

export const filtersIn = <R, P>({
  columns,
  hiddenFilters = [],
}: Pick<SheetData<R, P>, "columns" | "hiddenFilters">): NamedFilter<R>[] => [
  ...columns,
  ...hiddenFilters,
];

export function itemsOf<R>({ item, compare }: FilterSpec<R>, rows: readonly R[]): FilterItem[] {
  if (!item) return [];
  const found = new Map<string, FilterItem>();
  for (const row of rows) {
    const x = item(row) ?? { key: BLANK, label: "(Blanks)" };
    if (!found.has(x.key)) found.set(x.key, x);
  }
  const byName = (a: FilterItem, b: FilterItem) =>
    (a.group ?? "").localeCompare(b.group ?? "") || a.label.localeCompare(b.label);
  return [...found.values()].sort(
    (a, b) => Number(b.key === BLANK) - Number(a.key === BLANK) || (compare ?? byName)(a, b),
  );
}

export type ItemGroup = [name: string | undefined, items: FilterItem[]];
export function groupsOf(items: readonly FilterItem[]): ItemGroup[] {
  const groups = new Map<string | undefined, FilterItem[]>();
  for (const x of items) {
    const group = groups.get(x.group);
    if (group) group.push(x);
    else groups.set(x.group, [x]);
  }
  return [...groups];
}

export function describeFilter<R>(
  spec: FilterSpec<R>,
  { q, min, max, keys, months }: ColumnFilter,
  rows: readonly R[],
): string {
  const parts: string[] = [];
  if (q) parts.push(`“${q}”`);
  if (min && max) parts.push(`${min} to ${max}`);
  else if (min) parts.push(`${min} or more`);
  else if (max) parts.push(`up to ${max}`);
  if (months) {
    parts.push(
      describeMonths(
        months,
        rows.map((row) => spec.date?.(row) ?? ""),
      ),
    );
  }
  if (keys) {
    const items = itemsOf(spec, rows);
    const names = groupsOf(items).flatMap(([group, list]) => {
      const on = list.filter((x) => keys.includes(x.key));
      return group && list.length > 1 && on.length === list.length
        ? [group]
        : on.map((x) => x.label);
    });
    for (const key of keys) {
      if (!items.some((x) => x.key === key)) names.push(spec.nameOf?.(key) || "1 other");
    }
    parts.push(names.length > 2 ? `${names.length} selected` : names.join(", ") || "none");
  }
  return parts.join(", ");
}
