export type Arrangement = readonly string[];

interface Rules<R> {
  fits: (row: R) => boolean;
  compare: (a: R, b: R) => number;
  added: readonly string[];
}

// Given an earlier arrangement, rows keep their places even if an edit, or a change to another record
// such as their category, means they'd now sort or filter differently. So they don't move while being
// edited, and Delete or paste doesn't reach another row than the one that was selected.
export function arrange<R extends { id: string }>(
  before: Arrangement | null,
  rows: readonly R[],
  { fits, compare, added }: Rules<R>,
): Arrangement {
  const own = new Set(added);
  const byId = new Map(rows.map((row) => [row.id, row]));
  const last = added.filter((id) => byId.has(id));
  if (!before) {
    const others = rows.filter((row) => fits(row) && !own.has(row.id)).sort(compare);
    return [...others.map((row) => row.id), ...last];
  }
  const shown = before.flatMap((id) => {
    const row = byId.get(id);
    return row && !own.has(id) ? [row] : [];
  });
  const isShown = new Set(shown.map((row) => row.id));
  const others = rows.filter((row) => !isShown.has(row.id) && !own.has(row.id) && fits(row));
  for (const row of others) {
    const at = shown.findIndex((x) => compare(x, row) > 0);
    shown.splice(at < 0 ? shown.length : at, 0, row);
  }
  return [...shown.map((row) => row.id), ...last];
}

type Value = string | number | null;
const isEmpty = (v: Value) => v === null || v === "";
const compareValues = (a: Value, b: Value) => {
  if (typeof a === "number" && typeof b === "number") return a - b;
  return String(a).localeCompare(String(b));
};
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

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
    // Ids are UUIDv7, so comparing them puts rows in the order they were added.
    return ties * (compareText(a.date, b.date) || compareText(a.id, b.id));
  };
}
