import type { GetStatusResponse } from "@moneymap/contract/control";
import { useMutation } from "@tanstack/react-query";
import { errorText, isNotAllowed, isNotRunning } from "./api";
import { Backups } from "./Backups";
import { install, openInBrowser } from "./desktop";
import { isRestarting, Restarting, Update } from "./Update";
import { useStatus } from "./useStatus";

export function App() {
  const { data: status, dataUpdatedAt, error } = useStatus();
  if (error && status?.update && isRestarting(status, dataUpdatedAt)) {
    return <Restarting version={status.update.latestVersion} />;
  }
  if (error && isNotRunning(error)) return <NotRunning />;
  if (error) return <Failed error={error} />;
  if (!status) return null;
  return (
    <>
      <p className="computer">{status.computerName}</p>
      {status.paired ? (
        <Paired status={status} />
      ) : status.movingIn ? (
        <MovingIn />
      ) : (
        <Unpaired status={status} />
      )}
      {status.backup && <Backups status={status.backup} isPaired={status.paired} />}
      <Update version={status.version} update={status.update} />
    </>
  );
}

function Failed({ error }: { error: Error }) {
  return (
    <section className="card">
      <h1>{isNotAllowed(error) ? "You can’t change this" : "Something went wrong"}</h1>
      <p role="alert">
        {isNotAllowed(error)
          ? "Only an administrator of this computer can see or change MoneyMap Server."
          : errorText(error)}
      </p>
    </section>
  );
}

function NotRunning() {
  const start = useMutation({ mutationFn: install });
  return (
    <section className="card">
      <h1>MoneyMap Server isn’t running</h1>
      <p>
        It keeps your household’s records on this computer, and starts with it. If you just started
        the computer, give it a minute.
      </p>
      <button
        type="button"
        className="btn btn-primary"
        disabled={start.isPending}
        onClick={() => start.mutate()}
      >
        {start.isPending ? "Setting up…" : "Set up MoneyMap Server"}
      </button>
      {start.error && (
        <p className="problem" role="alert">
          {errorText(start.error)}
        </p>
      )}
    </section>
  );
}

const MovingIn = () => (
  <section className="card">
    <h1>Your household is moving here</h1>
    <p>
      This computer is copying the records from your old one. Leave both on until that’s done.
      Usually it only takes a few minutes.
    </p>
  </section>
);

function Unpaired({ status: { pairingCode, webOrigin } }: { status: GetStatusResponse }) {
  if (!pairingCode)
    return (
      <section className="card">
        <h1>Connecting…</h1>
        <p>If this doesn’t change in a minute, check that this computer is online.</p>
      </section>
    );
  return (
    <section className="card">
      <h1>Pair this computer</h1>
      <p>
        Your household’s records will be kept here. Open{" "}
        <button type="button" className="link" onClick={() => openInBrowser(webOrigin)}>
          {new URL(webOrigin).host}
        </button>{" "}
        on any device, sign in, choose <b>Create a household</b> and type this code. To move a
        household here from another computer, type it on the Household page there instead:
      </p>
      <output className="code">{pairingCode}</output>
      <p className="muted">
        Only use the code yourself. Whoever types it owns the household on this computer.
      </p>
    </section>
  );
}

function Paired({ status: { connected, webOrigin, securityCode } }: { status: GetStatusResponse }) {
  // Local mode has no cloud.
  const isOnline = connected || !webOrigin;
  return (
    <section className="card">
      <h1>{isOnline ? "This computer is paired" : "Can’t reach MoneyMap’s cloud"}</h1>
      <p>
        {isOnline
          ? "It keeps your household’s records. Leave it on so that everyone can reach them."
          : "People may not be able to connect right now. Check that this computer is online. MoneyMap Server keeps trying."}
      </p>
      {securityCode && (
        <p className="muted">
          If MoneyMap asks you to check this computer’s security code, it’s{" "}
          <code>{securityCode}</code>
        </p>
      )}
      {webOrigin && (
        <button
          type="button"
          className="btn btn-secondary"
          onClick={() => openInBrowser(webOrigin)}
        >
          Open MoneyMap
        </button>
      )}
    </section>
  );
}
