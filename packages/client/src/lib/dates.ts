import { createStore } from "zustand/vanilla";

const pad = (n: number) => String(n).padStart(2, "0");

export const isoDate = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// Months and days past the end carry over: (2026, 13, 1) is 2027-01-01, and (2026, 3, 0) is the
// last day of February.
export const dateOn = (y: number, m: number, d: number) => isoDate(new Date(y, m - 1, d));

export function dateParts(date: string): [year: number, month: number, day: number] {
  const [y = 0, m = 1, d = 1] = date.split("-").map(Number);
  return [y, m, d];
}

export function toLocalDate(date: string): Date {
  const [y, m, d] = dateParts(date);
  return new Date(y, m - 1, d);
}

// What to format, and in which time zone, to show a time in a household's zone. That can be an offset such as "-03:30",
// which not every phone can format in.
export function inZone(at: Date, zone: string | undefined): { at: Date; timeZone?: string } {
  const [, sign, hours, minutes] = /^([+-])(\d\d):(\d\d)$/.exec(zone ?? "") ?? [];
  if (!sign) return { at, timeZone: zone || undefined };
  const ms = (Number(hours) * 60 + Number(minutes)) * 60_000;
  return { at: new Date(at.getTime() + (sign === "-" ? -ms : ms)), timeZone: "UTC" };
}

const formatIn = (timeZone: string | undefined) =>
  new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  });

const zone = createStore<{ timeZone?: string; format: Intl.DateTimeFormat }>(() => ({
  format: formatIn(undefined),
}));

export const onTimeZoneChange = (listener: () => void) => zone.subscribe(listener);

// Today is the household's date, not the browser's, so it's the same for every member wherever
// they are.
export function setTimeZone(timeZone: string) {
  if (timeZone === zone.getState().timeZone) return;
  let format: Intl.DateTimeFormat;
  try {
    format = formatIn(inZone(new Date(), timeZone).timeZone);
  } catch {
    return;
  }
  zone.setState({ timeZone, format });
}

export function todayISO(now = new Date()): string {
  const { format, timeZone } = zone.getState();
  const parts = format.formatToParts(inZone(now, timeZone).at);
  const part = Object.fromEntries(parts.map((x) => [x.type, x.value]));
  return `${part.year}-${part.month}-${part.day}`;
}

const HOUR_MS = 3_600_000;

// Searched for rather than worked out, because a day can last 23 to 25 hours when clocks change.
export function msUntilTomorrow(now = new Date()): number {
  const today = todayISO(now);
  let before = 0;
  let after = 26 * HOUR_MS;
  while (after - before > 1) {
    const middle = Math.floor((before + after) / 2);
    if (todayISO(new Date(now.getTime() + middle)) === today) before = middle;
    else after = middle;
  }
  return after;
}

// Days since 1970, for telling how far apart dates are.
export function dayNumber(date: string): number {
  const [y, m, d] = dateParts(date);
  return Date.UTC(y, m - 1, d) / 86_400_000;
}

export function daysSince(date: string, today = todayISO()): number {
  return dayNumber(today) - dayNumber(date);
}

// Kept because making a format is slow, and the sheet formats hundreds of dates.
const formats = new Map<string, Intl.DateTimeFormat>();

export function fmtDate(
  date: string,
  options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric", year: "numeric" },
): string {
  const key = JSON.stringify(options);
  let format = formats.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat("en-US", options);
    formats.set(key, format);
  }
  return format.format(toLocalDate(date));
}

export function dayText(date: string): string {
  const n = daysSince(date);
  return n === 0 ? "Today" : n === 1 ? "Yesterday" : fmtDate(date);
}

const DAYS_AGO = 30;

// Such as "3 hours ago", or the date if it's been a month.
export function ago(then: Date, now = new Date()): string {
  const minutes = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  const date = todayISO(then);
  const days = daysSince(date, todayISO(now));
  // A day with a clock change can have 25 hours.
  if (hours < 24 || days < 1) return hours === 1 ? "1 hour ago" : `${hours} hours ago`;
  if (days >= DAYS_AGO) return `on ${fmtDate(date)}`;
  return days === 1 ? "yesterday" : `${days} days ago`;
}

export function fmtMoment(then: Date): string {
  const { at, timeZone } = inZone(then, zone.getState().timeZone);
  return new Intl.DateTimeFormat("en-US", {
    timeZone,
    dateStyle: "medium",
    timeStyle: "short",
  }).format(at);
}

export const WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

export function parseDate(text: string, today = todayISO()): string | null {
  const s = text.trim().toLowerCase().replace(/,/g, " ");
  const [thisYear, thisMonth, thisDay] = dateParts(today);
  const make = (y: number, m: number, d: number) => {
    const date = new Date(y, m - 1, d);
    return y >= 1000 && date.getMonth() === m - 1 && date.getDate() === d ? isoDate(date) : null;
  };
  // Without a year, a date more than a month ahead means last year, such as "Dec 28" typed in
  // January.
  const guess = (m: number, d: number) => {
    const date = make(thisYear, m, d);
    return date && daysSince(date, today) < -31 ? make(thisYear - 1, m, d) : date;
  };
  const withYear = (year: string | undefined, m: number, d: number) =>
    year ? make(year.length === 2 ? 2000 + Number(year) : Number(year), m, d) : guess(m, d);

  if (s === "today") return today;
  if (s === "yesterday") return dateOn(thisYear, thisMonth, thisDay - 1);

  const full = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(s);
  if (full) return make(Number(full[1]), Number(full[2]), Number(full[3]));

  const numbers = /^(\d{1,2})[-/.](\d{1,2})(?:[-/.](\d{4}|\d{2}))?$/.exec(s);
  if (numbers) {
    const [a, b] = [Number(numbers[1]), Number(numbers[2])];
    return a > 12 ? withYear(numbers[3], b, a) : withYear(numbers[3], a, b);
  }

  const monthFirst = /^([a-z]{3,9})\.?\s+(\d{1,2})(?:\s+(\d{4}|\d{2}))?$/.exec(s);
  const dayFirst = /^(\d{1,2})\s+([a-z]{3,9})\.?(?:\s+(\d{4}|\d{2}))?$/.exec(s);
  const words = monthFirst
    ? [monthFirst[1], monthFirst[2], monthFirst[3]]
    : dayFirst
      ? [dayFirst[2], dayFirst[1], dayFirst[3]]
      : null;
  if (words) {
    const month = MONTHS.indexOf((words[0] ?? "").slice(0, 3)) + 1;
    return month ? withYear(words[2], month, Number(words[1])) : null;
  }

  return /^\d{1,2}$/.test(s) ? make(thisYear, thisMonth, Number(s)) : null;
}
