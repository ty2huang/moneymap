import { resultOf } from "@moneymap/client/backups/result";
import { reasonText } from "@moneymap/client/backups/times";
import type { Backup, ServerStatus } from "@moneymap/contract/home";
import { Dialog } from "../ui/Dialog";
import { BackupTime } from "./BackupTime";
import { useLatestTask } from "./useBackups";

// Says how a backup or restore went, also to someone who has gone to another page since.
export function BackupResult() {
  const { latest, forget } = useLatestTask();
  if (!latest || latest.isPending) return null;
  const { title, text } = resultOf(latest);
  const { restored, status } = latest;
  return (
    <Dialog title={title} size="sm" cancelLabel="OK" onClose={forget}>
      <p className="confirm-text">
        {text ?? (restored && status && <Restored backup={restored} status={status} />)}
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
