import type { BackupStatus, GetStatusResponse, Problem } from "@moneymap/contract/control";
import { problemText } from "./api";
import { openInBrowser } from "./desktop";
import { isStaging } from "./edition";
import { Hero } from "./Hero";
import { moment } from "./moment";
import { Row, type ScreenName, takeFocus } from "./Screen";
import { ShowTray } from "./ShowTray";
import { isUpdating, UpdateRow, Updating } from "./Update";
import type { BackUpNow, BackupFolder } from "./useStatus";

interface Props {
  status: GetStatusResponse;
  backUp: BackUpNow;
  folder: BackupFolder;
  lastOpen: ScreenName | null;
  onOpen: (name: ScreenName) => void;
}

export function Home({ status, backUp, folder, lastOpen, onOpen }: Props) {
  const { backup, webOrigin, securityCode, checksDevices } = status;
  return (
    <>
      <Summary status={status} backUp={backUp} folder={folder} />
      <div className="home-end">
        <div className="rows">
          {backup && (
            <>
              <BackupsRow
                status={backup}
                isFocused={lastOpen === "backups"}
                onOpen={() => onOpen("backups")}
              />
              <Row
                icon="key"
                title="Recovery key"
                tone={backup.recoveryKeyConfirmed ? undefined : "warning"}
                isFocused={lastOpen === "recovery-key"}
                onOpen={() => onOpen("recovery-key")}
              >
                {backup.recoveryKeyConfirmed ? "Saved" : "Not saved yet"}
              </Row>
            </>
          )}
          <UpdateRow status={status} isFocused={lastOpen === "update"} onOpen={onOpen} />
        </div>
        {webOrigin && securityCode && (
          <div className="links">
            {checksDevices && (
              <HomeLink name="owner-recovery" lastOpen={lastOpen} onOpen={onOpen}>
                Let an owner back in
              </HomeLink>
            )}
            <HomeLink name="security-code" lastOpen={lastOpen} onOpen={onOpen}>
              Show security code
            </HomeLink>
          </div>
        )}
        <ShowTray />
      </div>
    </>
  );
}

interface HomeLinkProps extends Pick<Props, "lastOpen" | "onOpen"> {
  name: ScreenName;
  children: string;
}

const HomeLink = ({ name, lastOpen, onOpen, children }: HomeLinkProps) => (
  <button
    type="button"
    className="link-subtle"
    ref={lastOpen === name ? takeFocus : undefined}
    onClick={() => onOpen(name)}
  >
    {children}
  </button>
);

function Summary({ status, backUp, folder }: Pick<Props, "status" | "backUp" | "folder">) {
  const { backup, computerName, connected, update, webOrigin } = status;
  if (update && isUpdating(update)) return <Updating status={status} />;
  const open = (kind: "primary" | "secondary") =>
    webOrigin && (
      <button
        type="button"
        className={`btn btn-${kind} btn-block`}
        onClick={() => openInBrowser(webOrigin)}
      >
        Open MoneyMap
      </button>
    );
  // Local mode has no cloud.
  if (!connected && webOrigin) {
    return (
      <div className="summary">
        <Hero mood="bad" title="Can’t reach MoneyMap">
          Check this computer’s internet. It keeps trying.
        </Hero>
        {open("secondary")}
      </div>
    );
  }
  if (backup?.problem)
    return (
      <FailedBackup status={backup} problem={backup.problem} backUp={backUp} folder={folder} />
    );
  return (
    <div className="summary">
      <Hero mood="good" title="Your records are online">
        {computerName}
        {isStaging && <span className="edition">Staging</span>}
      </Hero>
      {open("primary")}
    </div>
  );
}

interface FailedBackupProps {
  status: BackupStatus;
  problem: Problem;
  backUp: BackUpNow;
  folder: BackupFolder;
}

function FailedBackup({ status, problem, backUp, folder }: FailedBackupProps) {
  const isBusy = status.busy || folder.isBusy || backUp.isPending;
  return (
    <div className="summary">
      <Hero mood="bad" title="The last backup failed" isAlert>
        {problemText(problem.kind)}
      </Hero>
      <div className="actions">
        <button
          type="button"
          className="btn btn-primary"
          disabled={isBusy}
          onClick={() => backUp.mutate(undefined)}
        >
          {status.busy || backUp.isPending ? "Working…" : "Back up now"}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={isBusy}
          onClick={() => folder.choose(status.folder)}
        >
          Choose folder…
        </button>
      </div>
    </div>
  );
}

interface BackupsRowProps {
  status: BackupStatus;
  isFocused: boolean;
  onOpen: () => void;
}

function BackupsRow({ status, isFocused, onOpen }: BackupsRowProps) {
  const { lastBackupAt, onSameDrive, problem, timeZone } = status;
  const last = lastBackupAt ? moment(lastBackupAt, timeZone) : "Nothing backed up yet";
  return (
    <Row
      icon="drive"
      title="Backups"
      tone={problem ? "danger" : onSameDrive ? "warning" : undefined}
      isFocused={isFocused}
      onOpen={onOpen}
    >
      {problem ? "The last one failed" : onSameDrive ? "Same drive as your records" : last}
    </Row>
  );
}
