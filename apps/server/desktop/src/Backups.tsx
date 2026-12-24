import type { BackupSchedule, BackupStatus } from "@moneymap/contract/control";
import type { Schedule as ScheduleChoice } from "@moneymap/web/backups/times";
import { useState } from "react";
import { errorText, server } from "./api";
import { moment } from "./moment";
import { Restore } from "./Restore";
import { ScheduleSetting } from "./ScheduleSetting";
import { Screen } from "./Screen";
import { type BackUpNow, useBackupChange, useBackupFolder } from "./useStatus";

interface Props {
  status: BackupStatus;
  backUp: BackUpNow;
  onBack: () => void;
}

export function Backups({ status, backUp, onBack }: Props) {
  const [isRestoring, setIsRestoring] = useState(false);
  const folder = useBackupFolder(status);
  const isBusy = folder.isBusy || backUp.isPending;
  const { lastBackupAt, lastFileAt, nextBackupAt, timeZone } = status;
  const checkedAt =
    lastFileAt && lastBackupAt && lastBackupAt.seconds > lastFileAt.seconds && lastBackupAt;
  return (
    <Screen title="Backups" onBack={onBack}>
      <p>
        {lastFileAt ? `Last one ${moment(lastFileAt, timeZone)}` : "Nothing is backed up here yet"}
        {checkedAt && (
          <>
            <br />
            No changes as of {moment(checkedAt, timeZone)}
          </>
        )}
        {nextBackupAt && (
          <>
            <br />
            Next one {moment(nextBackupAt, timeZone)}
          </>
        )}
      </p>
      {folder.problem && (
        <p className="problem" role="alert">
          {folder.problem}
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
        {folder.leftIn && (
          <p className="warning">
            Some earlier backups couldn’t be moved. They’re still in {folder.leftIn}
          </p>
        )}
        <div className="setting-controls">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isBusy}
            onClick={folder.choose}
          >
            {folder.isMoving ? "Moving…" : "Choose…"}
          </button>
          {!status.isStandardFolder && (
            <button type="button" className="link-subtle" disabled={isBusy} onClick={folder.reset}>
              Revert to default location
            </button>
          )}
        </div>
      </div>

      <Schedule schedule={status.schedule} />

      <div className="screen-end">
        <div className="actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isBusy}
            onClick={() => {
              folder.clearProblem();
              backUp.mutate(undefined);
            }}
          >
            {status.busy || backUp.isPending ? "Working…" : "Back up now"}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isBusy}
            onClick={() => setIsRestoring(true)}
          >
            Restore a backup…
          </button>
        </div>
        <button type="button" className="btn btn-primary btn-block" onClick={onBack}>
          Done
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
