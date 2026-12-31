import { moveText } from "@moneymap/client/cloud/moving";
import { updateSteps } from "@moneymap/client/cloud/serverStates";
import type { Member } from "@moneymap/client/data/model";
import { type HomeServer, MoveState, type ServerMove, ServerState } from "@moneymap/contract/cloud";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { DOWNLOADS, SERVER } from "../download/server";
import { Icon } from "../ui/Icon";
import { useServerUpdate } from "./useServerUpdate";

interface Props {
  householdId: string;
  name: string;
  server: HomeServer;
  // Set while the records move to another computer. It can't be updated then.
  move: ServerMove | undefined;
  // Who can update it, or null if this person can.
  owners: Member[] | null;
}

// In place of a page while the household can't be opened for this. The Household page still works.
export function ServerUpdate({ householdId, name, server, move, owners }: Props) {
  const { update, lookAgain, isLooking } = useServerUpdate(householdId);
  const computer = <strong>{server.label}</strong>;
  if (server.state === ServerState.UPDATING) return <Updating name={name} server={server} />;
  if (move) {
    const isWaiting = move.state === MoveState.NOT_APPROVED;
    return (
      <Notice title={`${name} is moving to ${move.serverLabel}`}>
        {isWaiting ? (
          <p>{moveText(move, server.label)}</p>
        ) : (
          <p>The records open again once they’re copied from {computer}.</p>
        )}
        <p className="unreach-foot">
          {isWaiting && !owners ? (
            <>
              Enter it on the <Link to="/household">Household</Link> page.
            </>
          ) : (
            <>
              The <Link to="/household">Household</Link> page shows how it goes.
            </>
          )}
        </p>
      </Notice>
    );
  }
  if (server.state === ServerState.UPDATE_FAILED && !owners) {
    return (
      <Notice title="The update didn’t work">
        <p>
          {computer} still has MoneyMap Server {server.version}, which is too old to open this
          household’s records. They’re safe.
        </p>
        <ol className="unreach-steps">
          <li>Restart {computer}, then try again.</li>
          <li>Check that it has at least 1 GB of free space.</li>
          <li>
            If it still doesn’t work, <DownloadLink>{`download ${SERVER.name}`}</DownloadLink> on it
            and install it again. The records stay where they are.
          </li>
        </ol>
        <Action onClick={update}>Try again</Action>
        <p className="unreach-foot">
          If it can’t run the new version, you can move the records to another computer on the{" "}
          <Link to="/household">Household</Link> page.
        </p>
      </Notice>
    );
  }
  return (
    <Notice title={`${name}’s server needs an update`}>
      <p>
        {computer} has MoneyMap Server {server.version}, which is too old to open this household’s
        records. They’re safe, and will be back once it’s updated.
      </p>
      {owners ? (
        <>
          <p className="unreach-ask">Ask {namesOf(owners)} to update it.</p>
          <Action onClick={lookAgain} isBusy={isLooking}>
            {isLooking ? "Checking…" : "Try again"}
          </Action>
        </>
      ) : server.canUpdate ? (
        <>
          <p className="unreach-ask">
            Updating backs the records up first, and takes about a minute.
          </p>
          <Action onClick={update}>Update now</Action>
        </>
      ) : (
        <p className="unreach-ask">
          <DownloadLink>{`Download ${SERVER.name}`}</DownloadLink> on {computer} and install it over
          the old version. From then on, it updates itself.
        </p>
      )}
      <p className="unreach-foot">
        Members are still on the <Link to="/household">Household</Link> page.
      </p>
    </Notice>
  );
}

function Updating({ name, server }: Pick<Props, "name" | "server">) {
  const steps = updateSteps(server);
  return (
    <section className="card unreach">
      <div className="empty-icon">
        <Icon name="server" size={22} />
      </div>
      <h2>Updating {name}’s server</h2>
      <p>This takes about a minute. You don’t need to keep this page open.</p>
      <ol className="update-steps">
        {steps.map((step, i) => {
          const is = i < server.updateStep ? "done" : i === server.updateStep ? "now" : "next";
          return (
            <li key={step} className={`is-${is}`} aria-current={is === "now" ? "step" : undefined}>
              <span className="update-mark">
                {is === "done" && <Icon name="check" size={14} />}
              </span>
              {step}
            </li>
          );
        })}
      </ol>
      <p className="sr-only" role="status">
        {steps[server.updateStep]}
      </p>
    </section>
  );
}

const Notice = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="card unreach">
    <div className="empty-icon is-off">
      <Icon name="server" size={22} />
    </div>
    <h2 role="status">{title}</h2>
    {children}
  </section>
);

interface ActionProps {
  onClick: () => void;
  isBusy?: boolean;
  children: ReactNode;
}

const Action = ({ onClick, isBusy = false, children }: ActionProps) => (
  <div className="unreach-actions">
    <button type="button" className="btn btn-primary" onClick={onClick} disabled={isBusy}>
      {children}
    </button>
  </div>
);

const DownloadLink = ({ children }: { children: string }) => (
  <a href={DOWNLOADS} target="_blank" rel="noopener">
    {children}
  </a>
);

const namesOf = (owners: Member[]) =>
  owners.length
    ? owners.map(({ userId, name }, i) => (
        <span key={userId}>
          {i > 0 && " or "}
          <strong>{name}</strong>
        </span>
      ))
    : "an owner";
