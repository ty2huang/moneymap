import { type Timestamp, timestampDate } from "@bufbuild/protobuf/wkt";
import { type Clock, clockDate, clockTime, daysSince } from "@moneymap/client/lib/dates";

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

// Such as "today at 3:00 AM" or "December 1, 2026 at 3:00 AM". The clock is the household's, which the schedule uses.
export function moment(stamp: Timestamp, clock: Clock, now = new Date()): string {
  const at = timestampDate(stamp);
  const time = clockTime(at, clock);
  const timeZone = "UTC";
  const days = -daysSince(clockDate(at, clock), clockDate(now, clock));
  const date =
    Math.abs(days) <= 1
      ? relative.format(days, "day")
      : time.toLocaleDateString("en-US", { dateStyle: "long", timeZone });
  return `${date} at ${time.toLocaleTimeString("en-US", { timeStyle: "short", timeZone })}`;
}
