import { useState } from "react";
import { useHouseholdState } from "../app/household";
import { RestoreDialog } from "./RestoreDialog";
import { useBackupTask, useLatestTask } from "./useBackups";

export function BackupActions({ timeZone }: { timeZone: string }) {
  const isOnline = useHouseholdState((s) => s.status === "live");
  const [isRestoring, setIsRestoring] = useState(false);
  const task = useBackupTask();
  const { latest } = useLatestTask();
  const button = {
    type: "button",
    className: "btn btn-secondary btn-sm",
    disabled: !isOnline || latest?.isPending,
    title: isOnline ? undefined : "Can’t be done while the server is offline",
  } as const;
  return (
    <>
      {latest?.isPending && latest.restored ? (
        <button {...button}>Restoring…</button>
      ) : (
        <button {...button} aria-label="Restore a backup" onClick={() => setIsRestoring(true)}>
          Restore
        </button>
      )}
      <button {...button} onClick={() => task.mutate(null)}>
        {latest?.isPending && !latest.restored ? "Backing up…" : "Back up now"}
      </button>
      {isRestoring && <RestoreDialog timeZone={timeZone} onClose={() => setIsRestoring(false)} />}
    </>
  );
}
