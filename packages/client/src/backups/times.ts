import { inZone, WEEKDAYS } from "../lib/dates";

export interface Schedule {
  weekly: boolean;
  weekday: number;
  hour: number;
}

const DAY_MS = 86_400_000;

// Such as "3:00am".
const short = (time: string) => time.replace(/\s/g, "").toLowerCase();

export const hourText = (hour: number) =>
  short(new Date(2000, 0, 1, hour).toLocaleTimeString("en-US", { timeStyle: "short" }));

// Such as "3:00am on Dec 1, 2026". In UTC, and saying so, if this device doesn't know the time zone.
export function momentText(moment: Date, zone: string): string {
  const shown = inZone(moment, zone);
  const { at } = shown;
  const isKnown = isTimeZone(shown.timeZone);
  const timeZone = isKnown ? shown.timeZone : "UTC";
  const time = short(at.toLocaleTimeString("en-US", { timeStyle: "short", timeZone }));
  const date = at.toLocaleDateString("en-US", { dateStyle: "medium", timeZone });
  return `${time}${isKnown ? "" : " UTC"} on ${date}`;
}

// The server can know newer ones than this device does.
function isTimeZone(timeZone: string | undefined): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone });
    return true;
  } catch {
    return false;
  }
}

export const scheduleText = ({ weekly, weekday, hour }: Schedule) =>
  `every ${weekly ? WEEKDAYS[weekday] : "day"} at ${hourText(hour)}`;

// Two days are allowed for a computer that was off.
export const isOverdue = (last: Date, { weekly }: Schedule, now = Date.now()) =>
  now - last.getTime() > ((weekly ? 7 : 1) + 2) * DAY_MS;

interface Reason {
  beforeRestore: boolean;
  beforeUpdate: boolean;
}

// Why the server made a backup that wasn't scheduled and that nobody asked for.
export const reasonText = ({ beforeRestore, beforeUpdate }: Reason) =>
  beforeRestore ? "Before a restore" : beforeUpdate ? "Before an update" : undefined;
