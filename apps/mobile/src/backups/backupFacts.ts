import { timestampDate } from "@bufbuild/protobuf/wkt";
import { isOverdue, momentText, type Schedule, scheduleText } from "@moneymap/client/backups/times";
import { isDeviceZone } from "@moneymap/client/data/zones";
import { ago, type Clock, daysSince, todayISO } from "@moneymap/client/lib/dates";
import type { ServerStatus } from "@moneymap/contract/home";
import type { Fact } from "../ui/Fact";
import { colors } from "../ui/theme";

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

export const scheduleFact = (schedule: Schedule, timeZone: string): Fact => ({
  label: "Backs up",
  text: capitalized(scheduleText(schedule)),
  note: isDeviceZone(timeZone) ? undefined : "In the household’s time zone.",
});

export function lastBackupFact(status: ServerStatus, computer: string, clock: Clock): Fact {
  const { lastBackupAt, backupSchedule, backupFailing } = status;
  const last = lastBackupAt && timestampDate(lastBackupAt);
  const isLate = Boolean(last && backupSchedule && isOverdue(last, backupSchedule));
  const isRecent = last && daysSince(todayISO(last)) < 30;
  const at = last && momentText(last, clock);
  return {
    label: "Last backup",
    text: !last || !at ? "None yet" : isRecent ? capitalized(ago(last)) : at,
    color: isLate || backupFailing ? colors.warning : undefined,
    note: backupFailing
      ? `The latest try failed. MoneyMap Server on ${computer} says why, and keeps trying.`
      : isRecent
        ? at
        : undefined,
  };
}

// Empty for someone who isn't an owner.
export const folderFact = ({ backupFolder }: ServerStatus): Fact => ({
  label: "Backup folder",
  text: backupFolder,
});
