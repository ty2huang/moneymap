/*
 * Which rows a sheet shows, and in what order. The order is fixed until a filter or the sort changes, so rows don't jump or
 * disappear while they're being edited.
 */

export interface Arrangement<R> {
  rows: readonly R[];
  view: object;
  ids: readonly string[];
}

interface Rules<R> {
  fits: (row: R) => boolean;
  compare: (a: R, b: R) => number;
  /** Rows the person added since the view last changed. They go last, above the blank line. */
  added: readonly string[];
}

export function arrange<R extends { id: string }>(
  before: Arrangement<R> | null,
  rows: readonly R[],
  view: object,
  { fits, compare, added }: Rules<R>,
): Arrangement<R> {
  const own = new Set(added);
  if (before?.view !== view) {
    const ids = rows
      .filter((row) => fits(row) && !own.has(row.id))
      .sort(compare)
      .map((row) => row.id);
    return { rows, view, ids: [...ids, ...added] };
  }
  const byId = new Map(rows.map((row) => [row.id, row]));
  const shown = before.ids.flatMap((id) => {
    const row = byId.get(id);
    return row && !own.has(id) ? [row] : [];
  });
  /* Rows from someone else, or brought back by undo, go where they'd be sorted. */
  const isShown = new Set(shown.map((row) => row.id));
  const others = rows.filter((row) => !isShown.has(row.id) && !own.has(row.id) && fits(row));
  for (const row of others) {
    const at = shown.findIndex((x) => compare(x, row) > 0);
    shown.splice(at < 0 ? shown.length : at, 0, row);
  }
  return {
    rows,
    view,
    ids: [...shown.map((row) => row.id), ...added.filter((id) => byId.has(id))],
  };
}

type Value = string | number | null;
const isEmpty = (v: Value) => v === null || v === "";
const compareValues = (a: Value, b: Value) => {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
};
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** Blanks go last either way. Ties: by date, then in the order they were added, which their ids are in. */
export function comparerOf<R extends { id: string; date: string }>(
  value: (row: R) => Value,
  dir: "asc" | "desc",
  isByDate: boolean,
) {
  const flip = dir === "asc" ? 1 : -1;
  const ties = isByDate ? flip : 1;
  return (a: R, b: R): number => {
    if (!isByDate) {
      const [x, y] = [value(a), value(b)];
      const byValue =
        isEmpty(x) || isEmpty(y)
          ? Number(isEmpty(x)) - Number(isEmpty(y))
          : flip * compareValues(x, y);
      if (byValue) return byValue;
    }
    return ties * (compareText(a.date, b.date) || compareText(a.id, b.id));
  };
}
