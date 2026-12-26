import type { Backup, ServerStatus } from "@moneymap/contract/home";
import { BackupProblem } from "./backupTask";

export interface FinishedTask {
  // Null if it made a backup.
  restored: Backup | null;
  status: ServerStatus | undefined;
  error: Error | null;
}

// How a backup or restore went. The text is missing for a restore that worked, because it has times to show in it.
export function resultOf({ restored, status, error }: FinishedTask): {
  title: string;
  text?: string;
} {
  if (error) {
    const failed = restored ? "Restore failed" : "Backup failed";
    const title = (error instanceof BackupProblem && error.title) || failed;
    return { title, text: error.message };
  }
  if (restored) return { title: "Backup restored" };
  if (status?.backupTask?.unchanged) {
    return {
      title: "Already backed up",
      text: "Nothing has changed since the last backup, so no new one was made.",
    };
  }
  return { title: "Backup successful", text: "Your household’s records are backed up." };
}
