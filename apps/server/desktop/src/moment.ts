import { type Timestamp, timestampDate } from "@bufbuild/protobuf/wkt";
import { inZone } from "@moneymap/client/lib/dates";

const DAY_MS = 86_400_000;

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

// Such as "today at 3:00 AM" or "December 1, 2026 at 3:00 AM", in the household's time zone, which the schedule uses.
// In UTC, and saying so, if this device doesn't know the zone.
export function moment(stamp: Timestamp, zone: string | undefined, now = Date.now()): string {
  const { at, timeZone, suffix } = inZone(timestampDate(stamp), zone);
  // This locale writes dates as YYYY-MM-DD, which Date.parse reads as midnight UTC.
  const dayOf = (date: Date) => Date.parse(date.toLocaleDateString("en-CA", { timeZone }));
  const days = Math.round((dayOf(at) - dayOf(inZone(new Date(now), zone).at)) / DAY_MS);
  const date =
    Math.abs(days) <= 1
      ? relative.format(days, "day")
      : at.toLocaleDateString("en-US", { dateStyle: "long", timeZone });
  return `${date} at ${at.toLocaleTimeString("en-US", { timeStyle: "short", timeZone })}${suffix}`;
}
