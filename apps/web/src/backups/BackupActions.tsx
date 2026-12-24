import { useState } from "react";
import { useHouseholdState } from "../app/household";
import { Dialog } from "../ui/Dialog";
import { RestoreDialog } from "./RestoreDialog";
import { useBackupTask } from "./useBackups";

export function BackupActions({ timeZone }: { timeZone: string }) {
  const isOnline = useHouseholdState((s) => s.status === "live");
  const [isRestoring, setIsRestoring] = useState(false);
  const backUp = useBackupTask();
  const offline = isOnline ? undefined : "Can’t be done while the server is offline";
  return (
    <div className="backup-actions">
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={!isOnline || backUp.isPending}
        title={offline}
        onClick={() => backUp.mutate(null)}
      >
        {backUp.isPending ? "Backing up…" : "Back up now"}
      </button>
      <button
        type="button"
        className="btn btn-secondary btn-sm"
        disabled={!isOnline || backUp.isPending}
        title={offline}
        onClick={() => setIsRestoring(true)}
      >
        Restore a backup
      </button>
      {backUp.isSuccess && (
        <Dialog title="Backup complete" size="sm" onClose={backUp.reset}>
          <p className="confirm-text">Your household’s records are backed up.</p>
        </Dialog>
      )}
      {backUp.isError && (
        <Dialog title="The backup didn’t work" size="sm" onClose={backUp.reset}>
          <p className="confirm-text">{backUp.error.message}</p>
        </Dialog>
      )}
      {isRestoring && <RestoreDialog timeZone={timeZone} onClose={() => setIsRestoring(false)} />}
    </div>
  );
}
