import { type Timestamp, timestampMs } from "@bufbuild/protobuf/wkt";

const DAY_MS = 86_400_000;

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

// Such as "today at 3:00 AM" or "December 1, 2026 at 3:00 AM", in the household's time zone, which the schedule uses.
export function moment(at: Timestamp, zone: string | undefined, now = Date.now()): string {
  const timeZone = zone || undefined;
  // This locale writes dates as YYYY-MM-DD, which Date.parse reads as midnight UTC.
  const dayOf = (ms: number) => Date.parse(new Date(ms).toLocaleDateString("en-CA", { timeZone }));
  const ms = timestampMs(at);
  const days = Math.round((dayOf(ms) - dayOf(now)) / DAY_MS);
  const date =
    Math.abs(days) <= 1
      ? relative.format(days, "day")
      : new Date(ms).toLocaleDateString("en-US", { dateStyle: "long", timeZone });
  return `${date} at ${new Date(ms).toLocaleTimeString("en-US", { timeStyle: "short", timeZone })}`;
}

export const HOURS = Array.from({ length: 24 }, (_, hour) => ({
  hour,
  label: new Date(2000, 0, 1, hour).toLocaleTimeString("en-US", { timeStyle: "short" }),
}));

export const WEEKDAYS = Array.from({ length: 7 }, (_, weekday) =>
  // January 2, 2000 was a Sunday.
  new Date(2000, 0, 2 + weekday).toLocaleDateString("en-US", { weekday: "long" }),
);
