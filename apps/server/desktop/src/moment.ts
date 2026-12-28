import { type Timestamp, timestampDate } from "@bufbuild/protobuf/wkt";
import { type Clock, clockTime, daysSince } from "@moneymap/client/lib/dates";

const relative = new Intl.RelativeTimeFormat("en", { numeric: "auto" });

export interface Zone {
  clock: Clock;
  timeZone: string;
}

// Like clockTime. The server is still the old one if an update couldn't restart it, and then it only sends the zone's name.
const timeIn = ({ clock, timeZone }: Zone, at: Date) =>
  timeZone && !clock.length
    ? new Date(`${at.toLocaleString("sv-SE", { timeZone }).replace(" ", "T")}Z`)
    : clockTime(at, clock);

const dateOf = (time: Date) => time.toISOString().slice(0, 10);

// Such as "today at 3:00 AM" or "December 1, 2026 at 3:00 AM". The zone is the household's, which the schedule uses.
export function moment(stamp: Timestamp, zone: Zone, now = new Date()): string {
  const at = timestampDate(stamp);
  const time = timeIn(zone, at);
  const timeZone = "UTC";
  const days = -daysSince(dateOf(time), dateOf(timeIn(zone, now)));
  const date =
    Math.abs(days) <= 1
      ? relative.format(days, "day")
      : time.toLocaleDateString("en-US", { dateStyle: "long", timeZone });
  return `${date} at ${time.toLocaleTimeString("en-US", { timeStyle: "short", timeZone })}`;
}
