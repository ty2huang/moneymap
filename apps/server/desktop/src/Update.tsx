import { type GetStatusResponse, UpdateState, type UpdateStatus } from "@moneymap/contract/control";
import { errorText } from "./api";
import { useUpdateNow } from "./useStatus";

// How long the server can be gone: it gets 5 minutes to start, and as long again if it goes back to the old version.
const MOST_RESTART_MS = 15 * 60_000;

export const isUpdating = ({ state }: UpdateStatus) =>
  state !== UpdateState.UNSPECIFIED && state !== UpdateState.FAILED;

export const isRestarting = (last: GetStatusResponse | undefined, heardAt: number) =>
  !!last?.update && isUpdating(last.update) && Date.now() - heardAt < MOST_RESTART_MS;

export const Restarting = ({ version }: { version: string }) => (
  <section className="card">
    <h1 role="status">Updating to version {version}</h1>
    <p>MoneyMap Server is restarting. This takes about a minute.</p>
  </section>
);

export function Update({ version, update }: { version: string; update: UpdateStatus | undefined }) {
  const start = useUpdateNow();
  if (!update?.canUpdate) return <p className="version">Version {version}</p>;
  const { latestVersion, state, problem } = update;
  if (isUpdating(update)) {
    return (
      <p className="version" role="status">
        Version {version} ·{" "}
        {latestVersion === version ? "Checking that it works…" : `Updating to ${latestVersion}…`}
      </p>
    );
  }
  const hasFailed = state === UpdateState.FAILED;
  const button = (
    <button
      type="button"
      className="btn btn-secondary btn-sm"
      disabled={start.isPending}
      onClick={() => start.mutate()}
    >
      {hasFailed ? "Try again" : "Update now"}
    </button>
  );
  if (hasFailed || start.error) {
    return (
      <section className="card">
        <h2>The update didn’t work</h2>
        <p>MoneyMap Server still has version {version}, and your records are safe.</p>
        <p className="problem" role="alert">
          {start.error ? errorText(start.error) : problem}
        </p>
        {button}
      </section>
    );
  }
  if (!latestVersion || latestVersion === version) {
    return (
      <p className="version">
        Version {version}
        {latestVersion && " · up to date"}
      </p>
    );
  }
  return (
    <section className="card update">
      <p>
        <b>Version {latestVersion} is available.</b> It installs by itself once nobody is using
        MoneyMap.
      </p>
      {button}
    </section>
  );
}
