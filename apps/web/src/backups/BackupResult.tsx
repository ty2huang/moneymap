import type { Backup, ServerStatus } from "@moneymap/contract/home";
import { Dialog } from "../ui/Dialog";
import { BackupTime } from "./BackupTime";
import { BackupProblem } from "./backupTask";
import { reasonText } from "./times";
import { useLatestTask } from "./useBackups";

// Says how a backup or restore went, also to someone who has gone to another page since.
export function BackupResult() {
  const { latest, forget } = useLatestTask();
  if (!latest || latest.isPending) return null;
  const { restored, status, error } = latest;
  const failed = restored ? "Restore failed" : "Backup failed";
  const worked = restored
    ? "Backup restored"
    : status?.backupTask?.unchanged
      ? "Already backed up"
      : "Backup successful";
  const title = !error ? worked : (error instanceof BackupProblem && error.title) || failed;
  return (
    <Dialog title={title} size="sm" cancelLabel="OK" onClose={forget}>
      <p className="confirm-text">
        {error?.message ??
          (restored && status ? (
            <Restored backup={restored} status={status} />
          ) : status?.backupTask?.unchanged ? (
            "Nothing has changed since the last backup, so no new one was made."
          ) : (
            "Your household’s records are backed up."
          ))}
      </p>
    </Dialog>
  );
}

function Restored({ backup, status }: { backup: Backup; status: ServerStatus }) {
  const { timeZone, backupTask } = status;
  const replaced = backupTask?.replaced;
  const reason = replaced && reasonText(replaced);
  return (
    <>
      Everyone’s records are back to how they were at{" "}
      <BackupTime backup={backup} timeZone={timeZone} />.
      {replaced && replaced.id !== backup.id && (
        <>
          {" "}
          To undo this, restore the backup from <BackupTime backup={replaced} timeZone={timeZone} />
          {reason && ` that says “${reason}”`}.
        </>
      )}
    </>
  );
}
