import { timestampDate } from "@bufbuild/protobuf/wkt";
import { CANCEL_MOVE_PROBLEMS } from "@moneymap/client/cloud/household";
import { moveText, moveToApprove, seeCodeText } from "@moneymap/client/cloud/moving";
import {
  canUpdateNow,
  isServerOnline,
  needsUpdate,
  versionNote,
} from "@moneymap/client/cloud/serverStates";
import { type HomeServer, MoveState, type ServerMove, ServerState } from "@moneymap/contract/cloud";
import { useState } from "react";
import { OnlineState } from "../backups/OnlineState";
import { ServerCard, ServerRow } from "../backups/ServerCard";
import { Icon } from "../ui/Icon";
import { ApproveMove } from "./ApproveMove";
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
  const { household } = details;
  if (!household?.server) return null;
  const { server, move } = household;
  const { label, state, lastSeenAt } = server;
  const isOnline = isServerOnline(server);
  const isUpdating = state === ServerState.UPDATING;
  const hasFailed = state === ServerState.UPDATE_FAILED;
  return (
    <ServerCard
      computer={<strong>{label}</strong>}
      isOwner={isOwner}
      row={
        <ServerRow
          icon="computer"
          title={
            <>
              <span>{label}</span>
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
            </>
          }
          actions={
            isOwner && (
              <>
                {!move && (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={isUpdating}
                    title={isUpdating ? "Can’t be moved while the server is updating" : undefined}
                    aria-label="Move to another computer"
                    onClick={() => setOpen("move")}
                  >
                    Move
                  </button>
                )}
                {canUpdateNow(household) && (
                  <button type="button" className="btn btn-primary btn-sm" onClick={update}>
                    {hasFailed ? "Try again" : "Update now"}
                  </button>
                )}
              </>
            )
          }
        >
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
          {isOwner && server.version && (
            <>
              {" · "}
              <Version server={server} />
            </>
          )}
        </ServerRow>
      }
    >
      {move && (
        <Moving
          householdId={householdId}
          isOwner={isOwner}
          move={move}
          oldComputer={label}
          onCancel={() =>
            change({
              save: () => households.cancelServerMove({ householdId }),
              done: "The move was cancelled",
              problems: CANCEL_MOVE_PROBLEMS,
            })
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
  const note = versionNote(server);
  return (
    <>
      version {server.version}
      {note && <>, {note.isLate ? <span className="is-late">{note.text}</span> : note.text}</>}
    </>
  );
}

interface MovingProps {
  householdId: string;
  isOwner: boolean;
  move: ServerMove;
  oldComputer: string;
  onCancel: () => void;
}

function Moving({ householdId, isOwner, move, oldComputer, onCancel }: MovingProps) {
  const [before, setBefore] = useState<string>();
  const toApprove = isOwner ? moveToApprove(move, before) : undefined;
  if (toApprove !== before) setBefore(toApprove);
  const asksForCode = isOwner && move.state === MoveState.NOT_APPROVED;
  return (
    <div className="moving">
      <Icon name="transfer" size={18} />
      <div role="status">
        <strong>Moving to {move.serverLabel}</strong>
        <p>{asksForCode ? seeCodeText(move) : moveText(move, oldComputer)}</p>
      </div>
      {isOwner && move.state !== MoveState.FINISHING && (
        <button type="button" className="btn btn-secondary btn-sm" onClick={onCancel}>
          Cancel move
        </button>
      )}
      {toApprove && (
        <ApproveMove
          key={toApprove}
          householdId={householdId}
          move={move}
          oldComputer={oldComputer}
        />
      )}
    </div>
  );
}
