import { dateOn, dateParts, todayISO } from "@moneymap/client/lib/dates";
import { monthYearText, startMonthOf } from "@moneymap/client/lib/months";

// Which dates a list shows: "all", a year or month such as "2026" or "2026-05", or "start", which is from the household's
// start date on. Null until someone chooses, which is the start date if there is one.
export type Period = string | null;

export const START = "start";
export const ALL = "all";

export const periodOf = (period: Period, startFrom: string | null) =>
  period ?? (startFrom ? START : ALL);

// Null if it's from the start date, but the household has none anymore.
export const periodStill = (period: Period, startFrom: string | null): Period =>
  period === START && !startFrom ? null : period;

export function isIn(date: string, period: string, startFrom: string | null, today = todayISO()) {
  if (period === ALL) return true;
  if (period === START) return !startFrom || date.slice(0, 7) >= startMonthOf(startFrom, today);
  return date.startsWith(period);
}

const MONTHS_BACK = 12;

const monthBefore = (today: string, months: number) => {
  const [year, month] = dateParts(today);
  return dateOn(year, month - months, 1).slice(0, 7);
};

export function periodOptions(
  rows: readonly { date: string }[],
  startFrom: string | null,
  today = todayISO(),
): { key: string; label: string; group?: string }[] {
  const [year] = dateParts(today);
  let [first, last] = [year, year];
  for (const { date } of rows) {
    const [inYear] = dateParts(date);
    first = Math.min(first, inYear);
    last = Math.max(last, inYear);
  }
  const years = Array.from({ length: last - first + 1 }, (_, i) => String(last - i));
  const months = Array.from({ length: MONTHS_BACK }, (_, i) => monthBefore(today, i));
  return [
    ...(startFrom
      ? [{ key: START, label: `Since ${monthYearText(startMonthOf(startFrom, today))}` }]
      : []),
    { key: ALL, label: "All dates" },
    ...months.map((key) => ({ key, label: monthYearText(key, "long"), group: "Months" })),
    ...years.map((key) => ({ key, label: key, group: "Years" })),
  ];
}

// The few that people choose most.
export const quickPeriods = (startFrom: string | null, today = todayISO()) => [
  { key: monthBefore(today, 0), label: "This month" },
  { key: monthBefore(today, 1), label: "Last month" },
  { key: today.slice(0, 4), label: today.slice(0, 4) },
  ...(startFrom
    ? [{ key: START, label: `Since ${monthYearText(startMonthOf(startFrom, today))}` }]
    : []),
  { key: ALL, label: "All dates" },
];

export function periodText(period: string, startFrom: string | null, today = todayISO()): string {
  const quick = quickPeriods(startFrom, today).find(({ key }) => key === period);
  return quick?.label ?? (period.length > 4 ? monthYearText(period) : period);
}
