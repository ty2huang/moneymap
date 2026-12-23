import { dateOn, dateParts, todayISO } from "../lib/dates";
import { monthYearText, startMonthOf } from "../sheet/months";

// "all", a household's start date, or "only-2025".
export type Range = string;
export const ALL: Range = "all";
const ONLY = "only-";

export function rangeText(range: Range): string {
  if (range === ALL) return "All dates";
  if (range === "last-12") return "Last 12 months";
  if (range === "this-year") return "This year";
  if (range.startsWith(ONLY)) return `${range.slice(ONLY.length)} only`;
  return `Since ${range.length === 4 ? range : monthYearText(range)}`;
}

// `first` is the first month with anything in it.
export function rangeOptions(first: string | undefined, now: Range, today = todayISO()): Range[] {
  const [thisYear] = dateParts(today);
  const firstYear = first ? dateParts(first)[0] : thisYear;
  const past = Array.from({ length: thisYear - firstYear }, (_, i) => thisYear - 1 - i);
  const options = [ALL, "last-12", "this-year", ...past.map((year) => `${ONLY}${year}`)];
  return options.includes(now) ? options : [...options, now];
}

export function isInRange(month: string, range: Range, today = todayISO()): boolean {
  if (month > today.slice(0, 7)) return false;
  if (range === ALL) return true;
  if (range.startsWith(ONLY)) return month.startsWith(range.slice(ONLY.length));
  return month >= startMonthOf(range, today);
}

// Every month from the first one to this one, also those without anything in them.
export function monthsSince(first: string | undefined, today = todayISO()): string[] {
  const now = today.slice(0, 7);
  if (!first || first > now) return [now];
  const [y, m] = dateParts(first);
  const months = [first];
  for (let i = 1; (months.at(-1) ?? now) < now; i++) {
    months.push(dateOn(y, m + i, 1).slice(0, 7));
  }
  return months;
}
