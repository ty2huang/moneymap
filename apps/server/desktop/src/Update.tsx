import { type GetStatusResponse, UpdateState, type UpdateStatus } from "@moneymap/contract/control";
import { errorText } from "./api";
import { appName } from "./edition";
import { Hero } from "./Hero";
import { Row, Screen, type ScreenName } from "./Screen";
import { useUpdateNow } from "./useStatus";

// How long the server can be gone: it gets 5 minutes to start, and as long again if it goes back to the old version.
const MOST_RESTART_MS = 15 * 60_000;

export const isUpdating = ({ state }: UpdateStatus) =>
  state !== UpdateState.UNSPECIFIED && state !== UpdateState.FAILED;

export const isRestarting = (last: GetStatusResponse | undefined, heardAt: number) =>
  !!last?.update && isUpdating(last.update) && Date.now() - heardAt < MOST_RESTART_MS;

const hasFailed = ({ update }: GetStatusResponse) => update?.state === UpdateState.FAILED;

// Whether a person can do something about an update.
export const needsUpdate = (status: GetStatusResponse) => {
  const { update, version } = status;
  if (!update?.canUpdate || isUpdating(update)) return false;
  return hasFailed(status) || (!!update.latestVersion && update.latestVersion !== version);
};

// Before and after it restarts, while the server still answers.
export const Updating = ({ status: { update, version } }: { status: GetStatusResponse }) =>
  update?.latestVersion === version ? (
    <Hero mood="busy" title="Almost done">
      Checking that version {version} works
    </Hero>
  ) : (
    <Hero mood="busy" title={`Updating to ${update?.latestVersion}`}>
      It restarts by itself
    </Hero>
  );

export const Restarting = ({ version }: { version?: string }) => (
  <Hero mood="busy" title={version ? `Updating to ${version}` : "Updating"}>
    Back in about a minute
  </Hero>
);

interface RowProps {
  status: GetStatusResponse;
  isFocused: boolean;
  onOpen: (name: ScreenName) => void;
}

export function UpdateRow({ status, isFocused, onOpen }: RowProps) {
  const { update, version } = status;
  const isUpToDate = update?.canUpdate && update.latestVersion === version && !isUpdating(update);
  const canOpen = needsUpdate(status);
  return (
    <Row
      icon="refresh"
      title={`Version ${version}`}
      tone={canOpen && hasFailed(status) ? "danger" : undefined}
      isFocused={isFocused}
      onOpen={canOpen ? () => onOpen("update") : undefined}
    >
      {canOpen
        ? hasFailed(status)
          ? "The update didn’t work"
          : `${update?.latestVersion} is available`
        : isUpToDate && "Up to date"}
    </Row>
  );
}

export function Update({ status, onBack }: { status: GetStatusResponse; onBack: () => void }) {
  const { update, version } = status;
  const start = useUpdateNow();
  const problem = start.error ? errorText(start.error) : update?.problem;
  return (
    <Screen title={hasFailed(status) ? "The update didn’t work" : "Update"} onBack={onBack}>
      <p>
        {hasFailed(status)
          ? `${appName} still has version ${version}, and your records are safe.`
          : `Version ${update?.latestVersion} installs by itself once nobody is using MoneyMap.`}
      </p>
      {problem && (
        <p className="problem" role="alert">
          {problem}
        </p>
      )}
      <div className="screen-end">
        <button
          type="button"
          className="btn btn-primary btn-block"
          disabled={start.isPending}
          onClick={() =>
            start.mutate(undefined, {
              // The answer is also a success if it couldn't start, and then it says why.
              onSuccess: ({ update: next }) => next?.state !== UpdateState.FAILED && onBack(),
            })
          }
        >
          {hasFailed(status) ? "Try again" : "Update now"}
        </button>
      </div>
    </Screen>
  );
}
