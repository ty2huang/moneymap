import { timestampDate } from "@bufbuild/protobuf/wkt";
import { isOverdue, momentText, scheduleText } from "@moneymap/client/backups/times";
import { zoneText } from "@moneymap/client/data/zones";
import { ago, daysSince, todayISO } from "@moneymap/client/lib/dates";
import type { IconName } from "@moneymap/client/look/icons";
import type { ServerStatus } from "@moneymap/contract/home";
import { Fragment, type ReactNode, use, useId, useState } from "react";
import { HouseholdContext, useHouseholdState } from "../app/household";
import { SERVER } from "../download/server";
import { Icon } from "../ui/Icon";
import { PlainList } from "../ui/PlainList";
import { Tip } from "../ui/Tip";
import { toast } from "../ui/toast";
import { BackupActions } from "./BackupActions";
import { ScheduleDialog } from "./ScheduleDialog";
import { useScheduleChange, useServerStatus } from "./serverStatus";

interface Props {
  // What to call the computer in a sentence.
  computer: ReactNode;
  isOwner: boolean;
  // The row about the computer, above the ones about its backups.
  row: ReactNode;
  children?: ReactNode;
}

export function ServerCard({ computer, isOwner, row, children }: Props) {
  const id = useId();
  // Only the server knows about its backups, and it can't be asked while the household isn't open.
  const canAsk = use(HouseholdContext) !== null;
  return (
    <section className="card" aria-labelledby={id}>
      <header className="card-header">
        <div>
          <h2 id={id}>Server</h2>
          <p>Keeps this household’s records on your own computer.</p>
        </div>
        <ServerHelp />
      </header>
      <PlainList className="server-rows">
        {row}
        {canAsk ? (
          <BackupRows computer={computer} isOwner={isOwner} />
        ) : (
          <NoBackupRows>Shown when the server is online</NoBackupRows>
        )}
      </PlainList>
      {children}
    </section>
  );
}

interface RowProps {
  icon: IconName;
  title: ReactNode;
  isLate?: boolean;
  actions?: ReactNode;
  children: ReactNode;
}

export const ServerRow = ({ icon, title, isLate = false, actions, children }: RowProps) => (
  <li>
    <span className={`server-icon ${isLate ? "is-late" : ""}`}>
      <Icon name={icon} />
    </span>
    <div className="server-row">
      <div className="server-info">
        <div className="server-title">{title}</div>
        <div className="server-detail">{children}</div>
      </div>
      {actions && <div className="server-actions">{actions}</div>}
    </div>
  </li>
);

const NoBackupRows = ({ children }: { children: ReactNode }) => (
  <ServerRow icon="clock" title="Backups">
    {children}
  </ServerRow>
);

function BackupRows({ computer, isOwner }: Pick<Props, "computer" | "isOwner">) {
  const { data: status, isError } = useServerStatus();
  const isLive = useHouseholdState((s) => s.status === "live");
  const isTooOld = useHouseholdState((s) => s.refusal === "server-too-old");
  if (!status) {
    return (
      <NoBackupRows>
        {isError
          ? "The server can’t say. It may need an update."
          : isLive
            ? "Asking the server…"
            : isTooOld
              ? "Shown once the server is updated"
              : "Shown when the server is online"}
      </NoBackupRows>
    );
  }
  return (
    <>
      {status.timeZone && <TimeZone timeZone={status.timeZone} computer={computer} />}
      <LastBackup status={status} computer={computer} />
      <BackupSchedule status={status} isOwner={isOwner} />
      {isOwner && status.backupFolder && <BackupFolder status={status} computer={computer} />}
    </>
  );
}

const TimeZone = ({ timeZone, computer }: { timeZone: string; computer: ReactNode }) => (
  <ServerRow
    icon="globe"
    title={
      <>
        Time zone
        <Tip label="About the time zone" className="help-btn" iconSize={16}>
          <span className="tip-row">
            It’s the reference time for everyone in the household, wherever they are. It decides
            what day it is.
          </span>
          <span className="tip-row">
            It’s always the same as the server’s. To change it, change the time zone of {computer}.
          </span>
        </Tip>
      </>
    }
  >
    {zoneText(timeZone)}
  </ServerRow>
);

const isInZone = (zone: string) => Intl.DateTimeFormat().resolvedOptions().timeZone === zone;

function BackupSchedule({ status, isOwner }: { status: ServerStatus; isOwner: boolean }) {
  const isOnline = useHouseholdState((s) => s.status === "live");
  const [isEditing, setIsEditing] = useState(false);
  const save = useScheduleChange();
  const schedule = save.isPending ? save.variables : status.backupSchedule;
  if (!schedule) return null;
  const text = scheduleText(schedule);
  return (
    <>
      <ServerRow
        icon="calendar"
        title="Backup schedule"
        actions={
          isOwner && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              title={isOnline ? undefined : "Can’t be changed while the server is offline"}
              aria-label="Change the backup schedule"
              disabled={!isOnline}
              onClick={() => setIsEditing(true)}
            >
              Change
            </button>
          )
        }
      >
        <div>{text.charAt(0).toUpperCase() + text.slice(1)}</div>
        {status.timeZone && !isInZone(status.timeZone) && (
          <div>Backup times are in the household’s time zone.</div>
        )}
      </ServerRow>
      {isEditing && (
        <ScheduleDialog
          schedule={schedule}
          onSave={(next) =>
            save.mutate(next, {
              onSuccess: () => toast(`Backs up ${scheduleText(next)}`),
              onError: () => toast("The schedule couldn’t be saved. Try again.", "error"),
            })
          }
          onClose={() => setIsEditing(false)}
        />
      )}
    </>
  );
}

type BackupProps = { status: ServerStatus; computer: ReactNode };

const BackupFolder = ({ status, computer }: BackupProps) => (
  <ServerRow
    icon="folder"
    title={
      <>
        Backup folder
        <Tip label="Changing the backup folder" className="help-btn" iconSize={16}>
          <span className="tip-row">
            To change it, open {SERVER.name} on {computer}, or run{" "}
            <code>{SERVER.command} backup</code> there. Only that computer can browse its own
            folders.
          </span>
          <span className="tip-row">
            It can be any folder the computer can reach, such as on a USB drive, a NAS or a synced
            folder. A second place, away from the records, is safer.
          </span>
        </Tip>
      </>
    }
  >
    <div>
      {status.backupFolder.split(/(?<=[\\/])/).map((part, i, parts) => (
        <Fragment key={parts.slice(0, i + 1).join("")}>
          {part}
          <wbr />
        </Fragment>
      ))}
    </div>
    {status.backupOnSameDrive && (
      <div>
        On the same drive as the records. Unless the folder syncs to the cloud, losing that drive
        loses both.
      </div>
    )}
  </ServerRow>
);

function LastBackup({ status, computer }: BackupProps) {
  const { lastBackupAt, backupSchedule, backupFailing, timeZone } = status;
  const last = lastBackupAt && timestampDate(lastBackupAt);
  const isLate = !!last && !!backupSchedule && isOverdue(last, backupSchedule);
  const isRecent = last && daysSince(todayISO(last)) < 30;
  return (
    <ServerRow
      icon="clock"
      title="Last backup"
      isLate={isLate || backupFailing}
      actions={status.canManageBackups && <BackupActions timeZone={timeZone} />}
    >
      <div>
        {last ? (
          <>
            {isRecent && (
              <>
                <span className={isLate ? "is-late" : undefined}>{ago(last)}</span>
                {" · "}
              </>
            )}
            <span className={isLate && !isRecent ? "is-late" : undefined}>
              {momentText(last, timeZone)}
            </span>
          </>
        ) : (
          "None yet"
        )}
      </div>
      {backupFailing && (
        <div className="is-late" role="alert">
          The latest try failed. MoneyMap Server on {computer} says why, and keeps trying.
        </div>
      )}
    </ServerRow>
  );
}

const ServerHelp = () => (
  <Tip label="How the server works" className="help-btn" iconSize={16}>
    <span className="tip-row">
      <strong>How members connect</strong> Their apps reach the server over an encrypted connection.
      Nothing to set up on their devices.
    </span>
    <span className="tip-row">
      <strong>Keeping it running</strong> The computer needs to stay on and online. MoneyMap Server
      starts with it.
    </span>
    <span className="tip-row">
      <strong>Backups</strong> They’re encrypted. Restoring one on another computer takes the
      recovery key, which MoneyMap Server shows. Keep a copy somewhere safe: MoneyMap doesn’t have
      it.
    </span>
    <span className="tip-row">
      <strong>What’s kept where</strong> Accounts, assets and records stay on the server. Members,
      roles and invites are kept by MoneyMap.
    </span>
  </Tip>
);
