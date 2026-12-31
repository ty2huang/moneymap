import type { SheetRow } from "./types";

export interface Spot {
  r: number;
  c: number;
  id: string | undefined;
}
export interface Selected {
  cur: Spot;
  end: Spot;
  isWhole: boolean;
}

const nowhere: Spot = { r: 0, c: 0, id: undefined };
export const nothing: Selected = { cur: nowhere, end: nowhere, isWhole: false };

export const clamp = (n: number, lo: number, hi: number) => Math.max(lo, Math.min(n, hi));

export const rangeOf = ({ cur, end }: Selected) => ({
  r1: Math.min(cur.r, end.r),
  r2: Math.max(cur.r, end.r),
  c1: Math.min(cur.c, end.c),
  c2: Math.max(cur.c, end.c),
});

export function spotAt(rows: readonly SheetRow[], r: number, c: number): Spot {
  const row = clamp(r, 0, Math.max(0, rows.length - 1));
  return { r: row, c, id: rows[row]?.id };
}

export function followRows(selected: Selected, rows: readonly SheetRow[]): Selected {
  const find = (spot: Spot): Spot => {
    if (spot.id !== undefined && rows[spot.r]?.id === spot.id) return spot;
    const found = spot.id === undefined ? -1 : rows.findIndex((row) => row.id === spot.id);
    return spotAt(rows, found >= 0 ? found : spot.r, spot.c);
  };
  const cur = find(selected.cur);
  const end = find(selected.end);
  return cur === selected.cur && end === selected.end ? selected : { ...selected, cur, end };
}

export function rowsIn<R extends SheetRow>(selected: Selected, rows: readonly R[]): R[] {
  const { r1, r2 } = rangeOf(selected);
  return rows.slice(r1, r2 + 1).filter((row) => !row.isNew);
}
