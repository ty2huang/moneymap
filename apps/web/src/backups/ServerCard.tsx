import { timestampDate } from "@bufbuild/protobuf/wkt";
import { ago, daysSince, todayISO } from "@moneymap/client/lib/dates";
import type { ServerStatus } from "@moneymap/contract/home";
import { Fragment, type ReactNode, use, useId, useState } from "react";
import { HouseholdContext, useHouseholdState } from "../app/household";
import { Icon } from "../ui/Icon";
import { Tip } from "../ui/Tip";
import { toast } from "../ui/toast";
import { BackupActions } from "./BackupActions";
import { ScheduleDialog } from "./ScheduleDialog";
import { useScheduleChange, useServerStatus } from "./serverStatus";
import { isOverdue, momentText, scheduleText } from "./times";

interface Props {
  // What to call the computer in a sentence.
  computer: ReactNode;
  isOwner: boolean;
  // Of MoneyMap Server.
  version: ReactNode;
  // Facts to show before the ones about backups.
  facts: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}

export function ServerCard(props: Props) {
  const { computer, isOwner, version, facts, actions, children } = props;
  const id = useId();
  // Only the server knows about its backups, and it can't be asked while the household isn't open.
  const canAsk = use(HouseholdContext) !== null;
  return (
    <section className="card server-card" aria-labelledby={id}>
      <header className="card-header">
        <div>
          <h2 id={id}>Server</h2>
          <p>
            This household’s accounts and records are kept on your own computer. MoneyMap doesn’t
            store them.
          </p>
        </div>
        <ServerHelp />
      </header>
      {canAsk ? (
        <FactsWithBackups computer={computer} isOwner={isOwner}>
          {facts}
        </FactsWithBackups>
      ) : (
        <dl className="server-facts">
          {facts}
          <NoBackupFacts>Shown when the server is online</NoBackupFacts>
        </dl>
      )}
      {children}
      {isOwner && (version || actions) && (
        <div className="card-foot">
          <span className="server-version">{version && <>MoneyMap Server {version}</>}</span>
          <div className="server-actions">{actions}</div>
        </div>
      )}
    </section>
  );
}

export const Fact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div>
    <dt>{label}</dt>
    <dd>{children}</dd>
  </div>
);

const NoBackupFacts = ({ children }: { children: ReactNode }) => (
  <Fact label="Backups">
    <span className="fact-unknown">{children}</span>
  </Fact>
);

type BackupProps = Pick<Props, "computer" | "isOwner"> & { children: ReactNode };

function FactsWithBackups({ computer, isOwner, children }: BackupProps) {
  const { data: status, isError } = useServerStatus();
  const isLive = useHouseholdState((s) => s.status === "live");
  const isTooOld = useHouseholdState((s) => s.refusal === "server-too-old");
  if (!status) {
    return (
      <dl className="server-facts">
        {children}
        <NoBackupFacts>
          {isError
            ? "The server can’t say. It may need an update."
            : isLive
              ? "Asking the server…"
              : isTooOld
                ? "Shown once the server is updated"
                : "Shown when the server is online"}
        </NoBackupFacts>
      </dl>
    );
  }
  return (
    <>
      <dl className="server-facts">
        {children}
        <BackupSchedule status={status} isOwner={isOwner} />
        {isOwner && status.backupFolder && (
          <Fact label="Backup folder">
            <BackupFolder status={status} computer={computer} />
          </Fact>
        )}
        <Fact label="Last backup">
          <LastBackup status={status} computer={computer} />
        </Fact>
      </dl>
      {status.canManageBackups && <BackupActions timeZone={status.timeZone} />}
      <p className="server-note">Times are in the household’s time zone.</p>
    </>
  );
}

function BackupSchedule({ status, isOwner }: { status: ServerStatus; isOwner: boolean }) {
  const isOnline = useHouseholdState((s) => s.status === "live");
  const [isEditing, setIsEditing] = useState(false);
  const save = useScheduleChange();
  const schedule = save.isPending ? save.variables : status.backupSchedule;
  if (!schedule) return null;
  const text = scheduleText(schedule);
  return (
    <Fact label="Backups">
      <span>{text.charAt(0).toUpperCase() + text.slice(1)}</span>
      {isOwner && (
        <button
          type="button"
          className="icon-btn"
          title={isOnline ? "Change" : "Can’t be changed while the server is offline"}
          aria-label="Change the backup schedule"
          disabled={!isOnline}
          onClick={() => setIsEditing(true)}
        >
          <Icon name="pencil" size={15} />
        </button>
      )}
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
    </Fact>
  );
}

type FactProps = { status: ServerStatus; computer: ReactNode };

const BackupFolder = ({ status, computer }: FactProps) => (
  <div>
    <div className="fact-line">
      <span className="server-name">
        {status.backupFolder.split(/(?<=[\\/])/).map((part, i, parts) => (
          <Fragment key={parts.slice(0, i + 1).join("")}>
            {part}
            <wbr />
          </Fragment>
        ))}
      </span>
      <Tip label="Changing the backup folder" className="help-btn" iconSize={16}>
        <span className="tip-row">
          To change it, open MoneyMap Server on {computer}, or run{" "}
          <code>moneymap-server backup</code> there. Only that computer can browse its own folders.
        </span>
        <span className="tip-row">
          It can be any folder the computer can reach, such as on a USB drive, a NAS or a synced
          folder. A second place, away from the records, is safer.
        </span>
      </Tip>
    </div>
    {status.backupOnSameDrive && (
      <p className="fact-note">
        On the same drive as the records. Unless the folder syncs to the cloud, losing that drive
        loses both.
      </p>
    )}
  </div>
);

function LastBackup({ status, computer }: FactProps) {
  const { lastBackupAt, backupSchedule, backupFailing, timeZone } = status;
  const last = lastBackupAt && timestampDate(lastBackupAt);
  const isLate = last && backupSchedule && isOverdue(last, backupSchedule);
  const isRecent = last && daysSince(todayISO(last)) < 30;
  return (
    <div>
      {last ? (
        <span className={isLate ? "state is-off" : undefined}>
          <span>
            {momentText(last, timeZone)}{" "}
            {isRecent && <span className="backup-ago">({ago(last)})</span>}
          </span>
        </span>
      ) : (
        <span className="fact-unknown">None yet</span>
      )}
      {backupFailing && (
        <p className="fact-note is-late" role="alert">
          The latest try failed. MoneyMap Server on {computer} says why, and keeps trying.
        </p>
      )}
    </div>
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
