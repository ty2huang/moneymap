import type { BackupSchedule, BackupStatus } from "@moneymap/contract/control";
import type { Schedule as ScheduleChoice } from "@moneymap/web/backups/times";
import { useState } from "react";
import { errorText, server } from "./api";
import { moment } from "./moment";
import { Restore } from "./Restore";
import { ScheduleSetting } from "./ScheduleSetting";
import { Screen } from "./Screen";
import { useBackupActions, useBackupChange } from "./useStatus";

export function Backups({ status, onBack }: { status: BackupStatus; onBack: () => void }) {
  const [isRestoring, setIsRestoring] = useState(false);
  const { problem, isWorking, isChoosing, backUp, chooseFolder, resetFolder } =
    useBackupActions(status);
  const { lastBackupAt, nextBackupAt, timeZone } = status;
  return (
    <Screen title="Backups" onBack={onBack}>
      <p>
        {lastBackupAt
          ? `Last one ${moment(lastBackupAt, timeZone)}`
          : "Nothing is backed up here yet"}
        {nextBackupAt && (
          <>
            <br />
            Next one {moment(nextBackupAt, timeZone)}
          </>
        )}
      </p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}

      <div className="setting">
        <h2>Folder</h2>
        <p className="path">{status.folder}</p>
        {status.onSameDrive && (
          <p className="warning">
            Same drive as your records.{" "}
            {status.isStandardFolder
              ? "Pick a USB or synced folder."
              : "Unless it syncs to the cloud, pick another."}
          </p>
        )}
        <div className="setting-controls">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isWorking || isChoosing}
            onClick={chooseFolder}
          >
            Choose…
          </button>
          {!status.isStandardFolder && (
            <button
              type="button"
              className="link-subtle"
              disabled={isWorking}
              onClick={resetFolder}
            >
              Use the standard folder
            </button>
          )}
        </div>
      </div>

      <Schedule schedule={status.schedule} />

      <div className="screen-end">
        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={isWorking}
          onClick={backUp}
        >
          {isWorking ? "Working…" : "Back up now"}
        </button>
        <button
          type="button"
          className="btn btn-ghost btn-block"
          disabled={isWorking}
          onClick={() => setIsRestoring(true)}
        >
          Restore a backup…
        </button>
      </div>
      {isRestoring && (
        <Restore folder={status.folder} timeZone={timeZone} onClose={() => setIsRestoring(false)} />
      )}
    </Screen>
  );
}

function Schedule({ schedule }: { schedule: BackupSchedule | undefined }) {
  const save = useBackupChange((next: ScheduleChoice) =>
    server.setBackupSchedule({ schedule: next }),
  );
  if (!schedule) return null;
  return (
    <ScheduleSetting
      schedule={save.isPending ? save.variables : schedule}
      error={save.error ? errorText(save.error) : undefined}
      onChange={save.mutate}
    />
  );
}
