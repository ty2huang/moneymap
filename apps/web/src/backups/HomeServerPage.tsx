import type { ServerStatus } from "@moneymap/contract/home";
import { useHouseholdState } from "../app/household";
import { PageHeader } from "../app/PageHeader";
import { ScheduleSetting } from "./ScheduleSetting";
import { useScheduleChange, useServerStatus } from "./serverStatus";
import { moment } from "./times";

export function HomeServerPage() {
  const { data: status, isError } = useServerStatus();
  return (
    <div className="setting-page">
      <PageHeader
        title="Home server"
        subtitle="The computer that keeps your household’s records."
        canEdit
      />
      {status ? (
        <>
          <Backups status={status} />
          <p className="version">MoneyMap Server {status.version}</p>
        </>
      ) : (
        <p className="pad-empty" role="status">
          {isError
            ? "Your home server can’t say how it’s doing. It may need an update."
            : "Asking your home server…"}
        </p>
      )}
    </div>
  );
}

function Backups({ status }: { status: ServerStatus }) {
  const isOwner = useHouseholdState((s) => s.role === "owner");
  const save = useScheduleChange();
  const schedule = save.isPending ? save.variables : status.backupSchedule;
  return (
    <section className="card" aria-labelledby="backups">
      <div className="card-header">
        <div>
          <h2 id="backups">Backups</h2>
          <p>
            {status.lastBackupAt
              ? `Backed up ${moment(status.lastBackupAt, status.timeZone)}.`
              : "Nothing is backed up yet."}
          </p>
        </div>
      </div>
      <div className="card-body">
        {status.backupFailing && (
          <p className="problem" role="alert">
            The latest backup didn’t work. MoneyMap Server on your home computer says why.
          </p>
        )}
        {status.backupOnSameDrive && (
          <p className="warning">
            Backups are on the same drive as your records, so losing the drive could lose both.
            {isOwner && " Choose another folder on your home computer."}
          </p>
        )}
        {status.backupFolder && (
          <div className="setting">
            <div className="setting-text">
              <h3>Folder</h3>
              <p className="path">{status.backupFolder}</p>
            </div>
          </div>
        )}
        {schedule && (
          <ScheduleSetting
            schedule={schedule}
            isDisabled={!isOwner}
            error={save.isError ? "It couldn’t be saved. Try again." : undefined}
            onChange={save.mutate}
          />
        )}
        <div className="setting">
          <p className="setting-hint">
            {isOwner ? (
              <>
                To change the folder, get the recovery key or restore a backup, open MoneyMap Server
                on your home computer, or run <code>moneymap-server backup</code> there.
              </>
            ) : (
              "Only owners can change the schedule."
            )}
          </p>
        </div>
      </div>
    </section>
  );
}
