import type { GetStatusResponse } from "@moneymap/contract/control";
import { Dialog } from "@moneymap/web/ui/Dialog";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { errorText, isNotAllowed, NotRunning } from "./api";
import { Backups } from "./Backups";
import { install, openInBrowser } from "./desktop";
import { appName } from "./edition";
import { Hero } from "./Hero";
import { Home } from "./Home";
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
import { type BackUpNow, useBackUpNow, useStart, useStatus } from "./useStatus";

export function App() {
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
  return <Running status={status} />;
}

function Running({ status }: { status: GetStatusResponse }) {
  const [open, setOpen] = useState<ScreenName | null>(null);
  // It's here because the person can go to another screen before it's done.
  const backUp = useBackUpNow();
  const finish = () => {
    setOpen(null);
    backUp.reset();
  };
  return (
    <>
      <OpenScreen status={status} backUp={backUp} open={open} onOpen={setOpen} />
      {backUp.isSuccess && (
        <Dialog title="Backup successful" size="sm" cancelLabel="OK" onClose={finish}>
          <p className="path">Your records are backed up to {backUp.data.backup?.folder}</p>
        </Dialog>
      )}
      {backUp.isError && (
        <Dialog title="Backup failed" size="sm" cancelLabel="OK" onClose={finish}>
          <p>{errorText(backUp.error)}</p>
        </Dialog>
      )}
    </>
  );
}

interface OpenScreenProps {
  status: GetStatusResponse;
  backUp: BackUpNow;
  open: ScreenName | null;
  onOpen: (name: ScreenName | null) => void;
}

function OpenScreen({ status, backUp, open, onOpen }: OpenScreenProps) {
  const [lastOpen, setLastOpen] = useState<ScreenName | null>(null);
  const show = (name: ScreenName) => {
    onOpen(name);
    setLastOpen(name);
  };
  const back = () => onOpen(null);

  if (open === "update" && needsUpdate(status)) return <Update status={status} onBack={back} />;
  if (!status.paired) {
    if (status.update && isUpdating(status.update)) return <Updating status={status} />;
    return (
      <>
        {status.movingIn ? <MovingIn /> : <Unpaired status={status} />}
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
    return <Backups status={status.backup} backUp={backUp} onBack={back} />;
  }
  if (open === "recovery-key" && status.backup) {
    return <RecoveryKey isSaved={status.backup.recoveryKeyConfirmed} onBack={back} />;
  }
  if (open === "security-code") return <SecurityCode code={status.securityCode} onBack={back} />;
  return <Home status={status} backUp={backUp} lastOpen={lastOpen} onOpen={show} />;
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

const MovingIn = () => (
  <Hero mood="busy" title="Your household is moving here">
    Leave both computers on until it’s done. Usually that takes a few minutes.
  </Hero>
);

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
        Sign in at{" "}
        <button type="button" className="link" onClick={() => openInBrowser(webOrigin)}>
          {new URL(webOrigin).host}
        </button>
        , create a household and type this code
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
