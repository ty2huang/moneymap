/*
 * A choice of months, for the timeline and what uses it. It's a list of them ('2026-05'), in order, with 'current' at the end
 * if they run up to this month or this year: then it keeps going as time passes.
 */
import { dateOn, dateParts, fmtDate, todayISO } from "../lib/dates";

export type Months = readonly string[];

const CURRENT = "current";
const thisMonth = () => todayISO().slice(0, 7);
const yearOf = (month: string) => month.slice(0, 4);

export const monthText = (month: string) => fmtDate(`${month}-01`, { month: "short" });
export const monthYearText = (month: string, style: "short" | "long" = "short") =>
  fmtDate(`${month}-01`, { month: style, year: "numeric" });

/** wholeYears: a year with rows later on in it still counts as current. */
export function endsNow(months: Months, wholeYears: boolean): boolean {
  const last = months.at(-1);
  if (!last) return false;
  const now = thisMonth();
  return last === now || (wholeYears && last > now && yearOf(last) === yearOf(now));
}

export const chooseMonths = (months: Months, wholeYears = false): Months =>
  endsNow(months, wholeYears) ? [...months, CURRENT] : months;

export function includesMonth(chosen: Months, month: string): boolean {
  if (chosen.includes(month)) return true;
  if (chosen.at(-1) !== CURRENT) return false;
  return month > (chosen.at(-2) ?? "") && month <= thisMonth(); /* a new month since it was made */
}

/** Every month from the first date to the last, or to this month, with no gaps. */
export function monthsOf(dates: readonly string[]): string[] {
  if (!dates.length) return [];
  let first = thisMonth();
  let last = first;
  for (const date of dates) {
    const month = date.slice(0, 7);
    if (month < first) first = month;
    if (month > last) last = month;
  }
  const [y, m] = dateParts(first);
  const months = [first];
  for (let i = 1; (months.at(-1) ?? last) < last; i++) months.push(dateOn(y, m + i, 1).slice(0, 7));
  return months;
}

export const isInOneGo = (months: Months, on: Months) =>
  on.length === 0 ||
  months.indexOf(on.at(-1) ?? "") - months.indexOf(on[0] ?? "") === on.length - 1;

/** "Mar 2025 – Aug 2026", or "2024 – 2025" for whole years. With gaps, how many months. */
export function rangeText(months: Months, on: Months, asYears: boolean): string {
  const [first, last] = [on[0], on.at(-1)];
  if (!first || !last) return "No months";
  if (!isInOneGo(months, on)) return `${on.length} separate months`;
  const chosen = new Set(on);
  const partial = new Set(on.map(yearOf));
  const isWhole = asYears && !months.some((m) => !chosen.has(m) && partial.has(yearOf(m)));
  const [from, to] = [first, last].map((m) => (isWhole ? yearOf(m) : monthYearText(m)));
  if (endsNow(on, isWhole)) return `${from} – Current`;
  return from === to ? String(from) : `${from} – ${to}`;
}

export function describeMonths(chosen: Months, dates: readonly string[]): string {
  const months = monthsOf(dates);
  return rangeText(
    months,
    months.filter((m) => includesMonth(chosen, m)),
    true,
  );
}

/**
 * The months a page starts with, from the household's preferences: "2026", "2026-05", "this-year" or "last-12". Null if that's
 * all of them.
 */
export function startMonths(from: string | null, dates: readonly string[]): Months | null {
  if (!from) return null;
  const [y, m] = dateParts(todayISO());
  /* The last 12 months include this one. */
  const start =
    from === "this-year" ? String(y) : from === "last-12" ? dateOn(y, m - 11, 1).slice(0, 7) : from;
  const months = monthsOf(dates);
  const on = months.filter((month) => month >= start);
  return on.length < months.length ? chooseMonths(on) : null;
}
