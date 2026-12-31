import { type GetStatusResponse, Problem_Kind } from "@moneymap/contract/control";
import { Dialog } from "@moneymap/web/ui/Dialog";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { errorText, isNotAllowed, NotRunning, problemOf } from "./api";
import { Backups } from "./Backups";
import { install, openInBrowser } from "./desktop";
import { appName } from "./edition";
import { Hero } from "./Hero";
import { Home } from "./Home";
import { moment } from "./moment";
import { OwnerRecovery, type Recovery, useOwnerRecovery } from "./OwnerRecovery";
import { RecoveryKey } from "./RecoveryKey";
import type { ScreenName } from "./Screen";
import { SecurityCode } from "./SecurityCode";
import { ShowTray } from "./ShowTray";
import {
  isRestarting,
  isUpdating,
  needsUpdate,
  Restarting,
  Update,
  UpdateRow,
  Updating,
} from "./Update";
import {
  type BackUpNow,
  type BackupFolder,
  useBackUpNow,
  useBackupFolder,
  useStart,
  useStatus,
} from "./useStatus";

export function App() {
  const [open, setOpen] = useState<ScreenName | null>(null);
  // These are here so that their result still shows after the person leaves the screen, or the server doesn't answer for a
  // moment.
  const backUp = useBackUpNow();
  const folder = useBackupFolder();
  const recovery = useOwnerRecovery();
  const finish = () => {
    setOpen(null);
    backUp.reset();
  };
  return (
    <>
      <Page backUp={backUp} folder={folder} recovery={recovery} open={open} onOpen={setOpen} />
      {!backUp.isIdle && !backUp.isPending && <BackUpResult backUp={backUp} onClose={finish} />}
      <FolderResult folder={folder} />
    </>
  );
}

// The button that started it can be gone or disabled by the time its dialog closes.
const startOfPage = () => document.querySelector<HTMLElement>(".screen h1, .row");

function FolderResult({ folder }: { folder: BackupFolder }) {
  const { error, leftIn, moved, movedTo, clear } = folder;
  if (!error && !leftIn && !moved) return null;
  return (
    <Dialog
      title={error ? "Folder not changed" : leftIn ? "Some backups weren’t moved" : "Backups moved"}
      size="sm"
      cancelLabel="OK"
      onClose={clear}
      returnFocus={startOfPage}
    >
      <p className="path">
        {error
          ? errorText(error)
          : leftIn
            ? `The folder is changed, but some backups are still in ${leftIn}`
            : `Your ${moved === 1 ? "backup is" : `${moved} backups are`} now in ${movedTo}`}
      </p>
    </Dialog>
  );
}

function BackUpResult({ backUp, onClose }: { backUp: BackUpNow; onClose: () => void }) {
  const { data, error } = backUp;
  const backup = data?.backup;
  const dialog = {
    size: "sm" as const,
    cancelLabel: "OK",
    onClose,
    returnFocus: startOfPage,
  };
  if (error) {
    return (
      <Dialog
        title={
          problemOf(error) === Problem_Kind.NOTHING_SAVED ? "Nothing to back up" : "Backup failed"
        }
        {...dialog}
      >
        <p>{errorText(error)}</p>
      </Dialog>
    );
  }
  if (data?.unchanged) {
    return (
      <Dialog title="Already backed up" {...dialog}>
        <p>
          Nothing has changed since the last backup, from{" "}
          {backup?.lastFileAt && moment(backup.lastFileAt, backup)}, so there’s no new one.
        </p>
      </Dialog>
    );
  }
  return (
    <Dialog title="Backup successful" {...dialog}>
      <p className="path">Your records are backed up to {backup?.folder}</p>
    </Dialog>
  );
}

interface PageProps {
  backUp: BackUpNow;
  folder: BackupFolder;
  recovery: Recovery;
  open: ScreenName | null;
  onOpen: (name: ScreenName | null) => void;
}

function Page(props: PageProps) {
  const { data: status, dataUpdatedAt, error } = useStatus();
  if (error && status?.update && isRestarting(status, dataUpdatedAt)) {
    return <Restarting version={status.update.latestVersion} />;
  }
  if (error instanceof NotRunning) {
    switch (error.installed) {
      case "stopped":
        return (
          <>
            <Stopped />
            <ShowTray />
          </>
        );
      case "stopping":
        return <Hero mood="busy" title="Stopping…" />;
      case "updating":
        return <Restarting />;
      default:
        return (
          <>
            <Down />
            <ShowTray />
          </>
        );
    }
  }
  if (error) return <Failed error={error} />;
  if (!status) return null;
  return <Running status={status} {...props} />;
}

function Running({
  status,
  backUp,
  folder,
  recovery,
  open,
  onOpen,
}: PageProps & { status: GetStatusResponse }) {
  const [lastOpen, setLastOpen] = useState<ScreenName | null>(null);
  const show = (name: ScreenName) => {
    // The code is made when someone asks for it, not when the screen appears again.
    if (name === "owner-recovery") recovery.mutate();
    onOpen(name);
    setLastOpen(name);
  };
  const back = () => onOpen(null);

  if (open === "update" && needsUpdate(status)) return <Update status={status} onBack={back} />;
  if (!status.paired) {
    if (status.update && isUpdating(status.update)) return <Updating status={status} />;
    return (
      <>
        {status.movingIn ? <MovingIn status={status} /> : <Unpaired status={status} />}
        {needsUpdate(status) && (
          <div className="rows">
            <UpdateRow status={status} isFocused={lastOpen === "update"} onOpen={show} />
          </div>
        )}
        <ShowTray />
      </>
    );
  }
  if (open === "backups" && status.backup) {
    return <Backups status={status.backup} backUp={backUp} folder={folder} onBack={back} />;
  }
  if (open === "recovery-key" && status.backup) {
    return <RecoveryKey isSaved={status.backup.recoveryKeyConfirmed} onBack={back} />;
  }
  if (open === "security-code") return <SecurityCode code={status.securityCode} onBack={back} />;
  if (open === "owner-recovery") return <OwnerRecovery recovery={recovery} onBack={back} />;
  return <Home status={status} backUp={backUp} folder={folder} lastOpen={lastOpen} onOpen={show} />;
}

const Failed = ({ error }: { error: Error }) => (
  <Hero
    mood="bad"
    title={isNotAllowed(error) ? "You can’t change this" : "Something went wrong"}
    isAlert
  >
    {isNotAllowed(error)
      ? `Only an administrator of this computer can see or change ${appName}.`
      : errorText(error)}
  </Hero>
);

function Stopped() {
  const start = useStart();
  return (
    <>
      <Hero mood="stopped" title={`${appName} is stopped`}>
        Nobody can open your records until you start it or restart this computer.
      </Hero>
      <button
        type="button"
        className="btn btn-primary btn-block"
        disabled={start.isPending}
        onClick={() => start.mutate()}
      >
        {start.isPending ? "Starting…" : "Start server"}
      </button>
      {start.error && (
        <p className="problem" role="alert">
          {errorText(start.error)}
        </p>
      )}
    </>
  );
}

function Down() {
  const start = useMutation({ mutationFn: install });
  return (
    <>
      <Hero mood="bad" title={`${appName} isn’t running`}>
        If you just started this computer, give it a minute.
      </Hero>
      <button
        type="button"
        className="btn btn-primary btn-block"
        disabled={start.isPending}
        onClick={() => start.mutate()}
      >
        {start.isPending ? "Setting up…" : `Set up ${appName}`}
      </button>
      {start.error && (
        <p className="problem" role="alert">
          {errorText(start.error)}
        </p>
      )}
    </>
  );
}

const WebApp = ({ origin }: { origin: string }) => (
  <button type="button" className="link" onClick={() => openInBrowser(origin)}>
    {new URL(origin).host}
  </button>
);

function MovingIn({ status: { moveCode, webOrigin } }: { status: GetStatusResponse }) {
  if (!moveCode) {
    return (
      <Hero mood="busy" title="Your household is moving here">
        Leave both computers on until it’s done. Usually that takes a few minutes.
      </Hero>
    );
  }
  return (
    <>
      <Hero title="Move your household here">
        Type this code on the Household page at <WebApp origin={webOrigin} />. Leave both computers
        on.
      </Hero>
      <output className="pairing-code" aria-label="Code">
        {moveCode}
      </output>
    </>
  );
}

function Unpaired({ status: { pairingCode, webOrigin } }: { status: GetStatusResponse }) {
  if (!pairingCode) {
    return (
      <Hero mood="busy" title="Connecting…">
        If this takes more than a minute, check this computer’s internet.
      </Hero>
    );
  }
  return (
    <>
      <Hero title="Pair this computer">
        Sign in at <WebApp origin={webOrigin} />, create a household and type this code
      </Hero>
      <output className="pairing-code" aria-label="Pairing code">
        {pairingCode}
      </output>
      <div className="notes">
        <p>Whoever types it owns the household, so keep it to yourself.</p>
        <p>Moving from another computer? Type it on the Household page there.</p>
      </div>
    </>
  );
}
