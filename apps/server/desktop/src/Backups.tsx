import { timestampMs } from "@bufbuild/protobuf/wkt";
import type { Schedule as ScheduleChoice } from "@moneymap/client/backups/times";
import type { BackupSchedule, BackupStatus } from "@moneymap/contract/control";
import { useState } from "react";
import { errorText, problemText, server } from "./api";
import { moment } from "./moment";
import { Restore } from "./Restore";
import { ScheduleSetting } from "./ScheduleSetting";
import { Screen } from "./Screen";
import { type BackUpNow, type BackupFolder, useBackupChange } from "./useStatus";

interface Props {
  status: BackupStatus;
  backUp: BackUpNow;
  folder: BackupFolder;
  onBack: () => void;
}

export function Backups({ status, backUp, folder, onBack }: Props) {
  const [isRestoring, setIsRestoring] = useState(false);
  const isBusy = status.busy || folder.isBusy || backUp.isPending;
  const { lastBackupAt, lastFileAt, nextBackupAt, timeZone } = status;
  const checkedAt =
    lastFileAt &&
    lastBackupAt &&
    timestampMs(lastBackupAt) > timestampMs(lastFileAt) &&
    lastBackupAt;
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
      {status.problem && (
        <p className="problem" role="alert">
          {problemText(status.problem.kind)}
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
            disabled={isBusy}
            onClick={() => folder.choose(status.folder)}
          >
            {folder.isMoving ? "Moving…" : "Choose…"}
          </button>
          {!status.isStandardFolder && (
            <button type="button" className="link-subtle" disabled={isBusy} onClick={folder.revert}>
              Revert to default location
            </button>
          )}
        </div>
        {lastFileAt && (
          <p className="muted">If you pick another folder, your backups move there.</p>
        )}
      </div>

      <Schedule schedule={status.schedule} />

      <div className="screen-end">
        <div className="actions">
          <button
            type="button"
            className="btn btn-secondary"
            disabled={isBusy}
            onClick={() => backUp.mutate(undefined)}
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
