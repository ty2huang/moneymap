import type { BackupSchedule, BackupStatus } from "@moneymap/contract/control";
import { useState } from "react";
import { errorText, problemText, server } from "./api";
import { pickFolder } from "./desktop";
import { RecoveryKey } from "./RecoveryKey";
import { Restore } from "./Restore";
import { HOURS, moment, WEEKDAYS } from "./times";
import { useBackupChange } from "./useStatus";

export function Backups({ status, isPaired }: { status: BackupStatus; isPaired: boolean }) {
  const [opened, setOpened] = useState<"key" | "restore" | null>(null);
  const setFolder = useBackupChange((folder: string) => server.setBackupFolder({ folder }));
  const backUp = useBackupChange(() => server.backUpNow({}));

  const choose = async () => {
    const folder = await pickFolder();
    if (folder) setFolder.mutate(folder);
  };
  const failed = setFolder.error ?? backUp.error;
  const problem = failed ? errorText(failed) : status.problem && problemText(status.problem.kind);
  return (
    <section className="card" aria-labelledby="backups">
      <h2 id="backups">Backups</h2>
      <p>
        <LastBackup status={status} isPaired={isPaired} />
      </p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}

      <div className="setting">
        <div className="setting-text">
          <h3>Folder</h3>
          <p className="path">
            {status.isStandardFolder && "On this computer: "}
            {status.folder}
          </p>
          {status.onSameDrive && (
            <p className="warning">
              This is on the same drive as your records, so losing the drive could lose both. Choose
              a USB drive, or a folder that syncs to the cloud.
            </p>
          )}
        </div>
        <div className="setting-buttons">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={setFolder.isPending}
            onClick={choose}
          >
            Choose…
          </button>
          {!status.isStandardFolder && (
            <button
              type="button"
              className="link-subtle"
              disabled={setFolder.isPending}
              onClick={() => setFolder.mutate("")}
            >
              Use the standard folder
            </button>
          )}
        </div>
      </div>

      <Schedule schedule={status.schedule} />

      <div className="setting">
        <div className="setting-text">
          <h3>Recovery key</h3>
          {status.recoveryKeyConfirmed ? (
            <p>Opens your backups on a new computer.</p>
          ) : (
            <p className="warning">
              Save it somewhere other than this computer. Without it, nobody can open your backups
              if this computer is lost.
            </p>
          )}
        </div>
        <button
          type="button"
          className={`btn btn-sm ${status.recoveryKeyConfirmed ? "btn-secondary" : "btn-primary"}`}
          onClick={() => setOpened("key")}
        >
          {status.recoveryKeyConfirmed ? "Show…" : "Save it…"}
        </button>
      </div>

      <div className="actions">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={!isPaired || status.busy || backUp.isPending}
          onClick={() => backUp.mutate(undefined)}
        >
          {status.busy || backUp.isPending ? "Working…" : "Back up now"}
        </button>
        <button
          type="button"
          className="btn btn-ghost"
          disabled={!isPaired || status.busy}
          onClick={() => setOpened("restore")}
        >
          Restore a backup…
        </button>
      </div>

      {opened === "key" && <RecoveryKey onClose={() => setOpened(null)} />}
      {opened === "restore" && (
        <Restore timeZone={status.timeZone} onClose={() => setOpened(null)} />
      )}
    </section>
  );
}

function LastBackup({ status, isPaired }: { status: BackupStatus; isPaired: boolean }) {
  if (!isPaired) return "Backups start once this computer is paired and has records.";
  const next =
    status.nextBackupAt && `The next one is ${moment(status.nextBackupAt, status.timeZone)}.`;
  return status.lastBackupAt
    ? `Backed up ${moment(status.lastBackupAt, status.timeZone)}. ${next}`
    : `Nothing is backed up here yet. ${next}`;
}

function Schedule({ schedule }: { schedule: BackupSchedule | undefined }) {
  const save = useBackupChange((next: { weekly: boolean; weekday: number; hour: number }) =>
    server.setBackupSchedule({ schedule: next }),
  );
  if (!schedule) return null;
  // While it's being saved, the new one shows.
  const { weekly, weekday, hour } = save.isPending ? save.variables : schedule;
  return (
    <div className="setting">
      <div className="setting-text">
        <h3>Schedule</h3>
        <p>If the computer is off then, it backs up once it’s on again.</p>
        {save.error && (
          <p className="problem" role="alert">
            {errorText(save.error)}
          </p>
        )}
      </div>
      <div className="schedule">
        <select
          className="select select-sm"
          aria-label="Day"
          value={weekly ? weekday : "daily"}
          onChange={({ target: { value } }) =>
            save.mutate({
              hour,
              weekly: value !== "daily",
              weekday: value === "daily" ? weekday : Number(value),
            })
          }
        >
          <option value="daily">Every day</option>
          {WEEKDAYS.map((name, day) => (
            <option key={name} value={day}>
              {name}s
            </option>
          ))}
        </select>
        <select
          className="select select-sm"
          aria-label="Time"
          value={hour}
          onChange={({ target }) => save.mutate({ weekly, weekday, hour: Number(target.value) })}
        >
          {HOURS.map((option) => (
            <option key={option.hour} value={option.hour}>
              {option.label}
            </option>
          ))}
        </select>
      </div>
    </div>
  );
}
