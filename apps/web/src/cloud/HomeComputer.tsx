import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Code } from "@connectrpc/connect";
import { hasNewer, isServerOnline, needsUpdate } from "@moneymap/client/cloud/serverStates";
import { type HomeServer, MoveState, type ServerMove, ServerState } from "@moneymap/contract/cloud";
import { useState } from "react";
import { OnlineState } from "../backups/OnlineState";
import { Fact, ServerCard } from "../backups/ServerCard";
import { Icon } from "../ui/Icon";
import { households } from "./api";
import type { CardProps } from "./Card";
import { useHouseholdChange } from "./householdDetails";
import { MoveDialog } from "./MoveDialog";
import { RenameDialog } from "./RenameDialog";
import { useServerUpdate } from "./useServerUpdate";

export function HomeComputer({ householdId, details, isOwner }: CardProps) {
  const { change } = useHouseholdChange(householdId);
  const { update } = useServerUpdate(householdId);
  const [open, setOpen] = useState<"rename" | "move" | null>(null);
  const close = () => setOpen(null);
  const { server, move } = details.household ?? {};
  if (!server) return null;
  const { label, state, lastSeenAt } = server;
  const isOnline = isServerOnline(server);
  const isUpdating = state === ServerState.UPDATING;
  const hasFailed = state === ServerState.UPDATE_FAILED;
  const canUpdate =
    isOnline && server.canUpdate && !move && (hasFailed || needsUpdate(server) || hasNewer(server));
  const facts = (
    <>
      <Fact label="Status">
        {isUpdating ? (
          <span className="state is-busy">Updating</span>
        ) : isOnline && needsUpdate(server) ? (
          <span className="state is-off">Needs an update</span>
        ) : (
          <OnlineState
            isOnline={isOnline}
            {...(lastSeenAt && { lastSeen: timestampDate(lastSeenAt) })}
          />
        )}
      </Fact>
      <Fact label="Computer">
        <span className="server-name">{label}</span>
        {isOwner && (
          <button
            type="button"
            className="icon-btn"
            title="Rename"
            aria-label="Rename the computer"
            onClick={() => setOpen("rename")}
          >
            <Icon name="pencil" size={15} />
          </button>
        )}
      </Fact>
    </>
  );
  return (
    <ServerCard
      computer={<strong>{label}</strong>}
      isOwner={isOwner}
      version={server.version && <Version server={server} />}
      facts={facts}
      actions={
        <>
          {!move && (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={isUpdating}
              title={isUpdating ? "Can’t be moved while the server is updating" : undefined}
              onClick={() => setOpen("move")}
            >
              Move to another computer
            </button>
          )}
          {canUpdate && (
            <button type="button" className="btn btn-primary btn-sm" onClick={update}>
              {hasFailed ? "Try again" : "Update now"}
            </button>
          )}
        </>
      }
    >
      {move && (
        <Moving
          move={move}
          oldComputer={label}
          onCancel={
            isOwner
              ? () =>
                  change({
                    save: () => households.cancelServerMove({ householdId }),
                    done: "The move was cancelled",
                    problems: {
                      [Code.FailedPrecondition]:
                        "It’s too late to cancel. The move is almost done.",
                    },
                  })
              : undefined
          }
        />
      )}
      {open === "move" && (
        <MoveDialog
          householdId={householdId}
          oldComputer={label}
          isOldOnline={isOnline}
          onClose={close}
        />
      )}
      {open === "rename" && (
        <RenameDialog
          title="Rename computer"
          label="Computer name"
          hint="Only used in MoneyMap. It doesn’t rename the computer itself."
          name={label}
          onSave={(serverLabel) =>
            change({
              save: () => households.updateHousehold({ householdId, serverLabel }),
              done: "Computer renamed",
            })
          }
          onClose={close}
        />
      )}
    </ServerCard>
  );
}

function Version({ server }: { server: HomeServer }) {
  const { state, version, latestVersion } = server;
  const late = (text: string) => <span className="is-late">{text}</span>;
  const status =
    state === ServerState.UPDATING
      ? hasNewer(server) && `updating to ${latestVersion}`
      : state === ServerState.UPDATE_FAILED
        ? late("update failed")
        : !isServerOnline(server)
          ? null
          : needsUpdate(server)
            ? late("update required")
            : hasNewer(server)
              ? `${latestVersion} is available`
              : latestVersion && "up to date";
  return (
    <>
      {version}
      {status && <> · {status}</>}
    </>
  );
}

interface MovingProps {
  move: ServerMove;
  oldComputer: string;
  onCancel: (() => void) | undefined;
}

function Moving({ move: { serverLabel, state }, oldComputer, onCancel }: MovingProps) {
  const progress: Partial<Record<MoveState, string>> = {
    [MoveState.FINISHING]: "Almost done.",
    [MoveState.NEW_SERVER_OFFLINE]: `${serverLabel} is offline. Turn it on to continue.`,
    [MoveState.OLD_SERVER_UNREACHABLE]: `${serverLabel} can’t reach ${oldComputer}. Check that both are on and online.`,
    [MoveState.NEW_SERVER_TOO_OLD]: `Install the newest MoneyMap Server on ${serverLabel} to continue.`,
    [MoveState.FAILED]: `${serverLabel} couldn’t save the records. Check that its disk has room. It keeps trying.`,
  };
  return (
    <div className="moving" role="status">
      <Icon name="transfer" size={18} />
      <div>
        <strong>Moving to {serverLabel}</strong>
        <p>{progress[state] ?? "Copying the records. Nobody can use them until it’s done."}</p>
      </div>
      {onCancel && state !== MoveState.FINISHING && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
          Cancel move
        </button>
      )}
    </div>
  );
}
