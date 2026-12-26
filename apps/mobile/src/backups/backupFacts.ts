import { timestampDate } from "@bufbuild/protobuf/wkt";
import { isOverdue, momentText, type Schedule, scheduleText } from "@moneymap/client/backups/times";
import { ago, daysSince, todayISO } from "@moneymap/client/lib/dates";
import type { ServerStatus } from "@moneymap/contract/home";
import type { Fact } from "../ui/Fact";
import { colors } from "../ui/theme";

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

const isInZone = (zone: string) => Intl.DateTimeFormat().resolvedOptions().timeZone === zone;

export const scheduleFact = (schedule: Schedule, timeZone: string): Fact => ({
  label: "Backs up",
  text: capitalized(scheduleText(schedule)),
  note: timeZone && !isInZone(timeZone) ? "In the household’s time zone." : undefined,
});

export function lastBackupFact(status: ServerStatus, computer: string): Fact {
  const { lastBackupAt, backupSchedule, backupFailing, timeZone } = status;
  const last = lastBackupAt && timestampDate(lastBackupAt);
  const isLate = Boolean(last && backupSchedule && isOverdue(last, backupSchedule));
  const isRecent = last && daysSince(todayISO(last)) < 30;
  const at = last && momentText(last, timeZone);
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
export const folderFact = ({ backupFolder, backupOnSameDrive }: ServerStatus): Fact => ({
  label: "Backup folder",
  text: backupFolder,
  note: backupOnSameDrive
    ? "On the same drive as the records. Unless the folder syncs to the cloud, losing that drive loses both."
    : undefined,
});
