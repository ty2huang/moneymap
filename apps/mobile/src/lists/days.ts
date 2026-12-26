import { daysSince, fmtDate, todayISO } from "@moneymap/client/lib/dates";

export interface Dated {
  id: string;
  date: string;
}

export type ListItem<R extends Dated> =
  | { is: "day"; key: string; date: string }
  | { is: "row"; key: string; row: R; isFirst: boolean; isLast: boolean };

export const latestFirst = (a: Dated, b: Dated) =>
  // Ids are UUIDv7, so comparing them puts rows in the order they were added.
  a.date === b.date ? (a.id < b.id ? 1 : -1) : a.date < b.date ? 1 : -1;

// A day's rows share a card, so each one knows if it's at an end of it. The rows have to be in order already.
export const itemsOf = <R extends Dated>(rows: readonly R[]): ListItem<R>[] =>
  rows.flatMap((row, i): ListItem<R>[] => {
    const isFirst = rows[i - 1]?.date !== row.date;
    const isLast = rows[i + 1]?.date !== row.date;
    const item: ListItem<R> = { is: "row", key: row.id, row, isFirst, isLast };
    return isFirst ? [{ is: "day", key: row.date, date: row.date }, item] : [item];
  });

export const longDate = (date: string, today = todayISO()) =>
  fmtDate(date, {
    weekday: "long",
    month: "long",
    day: "numeric",
    ...(date.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
  });

export function dayTitle(date: string, today = todayISO()): string {
  const days = daysSince(date, today);
  return days === 0 ? "Today" : days === 1 ? "Yesterday" : longDate(date, today);
}
