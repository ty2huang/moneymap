import type { BackupStatus, GetStatusResponse } from "@moneymap/contract/control";
import { openInBrowser } from "./desktop";
import { isStaging } from "./edition";
import { Hero } from "./Hero";
import { moment } from "./moment";
import { Row, type ScreenName, takeFocus } from "./Screen";
import { isUpdating, UpdateRow } from "./Update";
import { useBackupActions } from "./useStatus";

interface Props {
  status: GetStatusResponse;
  lastOpen: ScreenName | null;
  onOpen: (name: ScreenName) => void;
}

export function Home({ status, lastOpen, onOpen }: Props) {
  const { backup, webOrigin, securityCode } = status;
  return (
    <>
      <Summary status={status} />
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
          <button
            type="button"
            className="link-subtle"
            ref={lastOpen === "security-code" ? takeFocus : undefined}
            onClick={() => onOpen("security-code")}
          >
            Show security code
          </button>
        )}
      </div>
    </>
  );
}

function Summary({ status }: { status: GetStatusResponse }) {
  const { backup, computerName, connected, update, version, webOrigin } = status;
  if (update && isUpdating(update)) {
    return update.latestVersion === version ? (
      <Hero mood="busy" title="Almost done">
        Checking that version {version} works
      </Hero>
    ) : (
      <Hero mood="busy" title={`Updating to ${update.latestVersion}`}>
        It restarts by itself
      </Hero>
    );
  }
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
  if (backup?.problem) return <FailedBackup status={backup} />;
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

function FailedBackup({ status }: { status: BackupStatus }) {
  const { problem, isWorking, backUp, chooseFolder } = useBackupActions(status);
  return (
    <div className="summary">
      <Hero mood="bad" title="The last backup failed" isAlert>
        {problem}
      </Hero>
      <div className="actions">
        <button type="button" className="btn btn-primary" disabled={isWorking} onClick={backUp}>
          {isWorking ? "Working…" : "Back up now"}
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          disabled={isWorking}
          onClick={chooseFolder}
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
  const last = lastBackupAt && moment(lastBackupAt, timeZone);
  return (
    <Row
      icon="drive"
      title="Backups"
      tone={problem ? "danger" : onSameDrive ? "warning" : undefined}
      isFocused={isFocused}
      onOpen={onOpen}
    >
      {!last
        ? "Nothing backed up yet"
        : problem
          ? `Last: ${last}`
          : onSameDrive
            ? "Same drive as your records"
            : last}
    </Row>
  );
}
