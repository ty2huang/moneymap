import { useState } from "react";
import { useHouseholdState } from "../app/household";
import { RestoreDialog } from "./RestoreDialog";
import { useBackUpNow, useLatestBackUp } from "./useBackups";

export function BackupActions({ timeZone }: { timeZone: string }) {
  const isOnline = useHouseholdState((s) => s.status === "live");
  const [isRestoring, setIsRestoring] = useState(false);
  const backUp = useBackUpNow();
  const isBackingUp = useLatestBackUp().latest?.status === "pending";
  const button = {
    type: "button",
    className: "btn btn-secondary btn-sm",
    disabled: !isOnline || isBackingUp,
    title: isOnline ? undefined : "Can’t be done while the server is offline",
  } as const;
  return (
    <div className="backup-actions">
      <button {...button} onClick={() => backUp.mutate(null)}>
        {isBackingUp ? "Backing up…" : "Back up now"}
      </button>
      <button {...button} onClick={() => setIsRestoring(true)}>
        Restore a backup
      </button>
      {isRestoring && <RestoreDialog timeZone={timeZone} onClose={() => setIsRestoring(false)} />}
    </div>
  );
}
