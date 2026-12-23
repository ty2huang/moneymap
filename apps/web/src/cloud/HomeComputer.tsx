import { timestampDate } from "@bufbuild/protobuf/wkt";
import { Code } from "@connectrpc/connect";
import { MoveState, type ServerMove, ServerState } from "@moneymap/contract/cloud";
import { useState } from "react";
import { ago } from "../lib/dates";
import { Icon } from "../ui/Icon";
import { households } from "./api";
import { Card, type CardProps } from "./Card";
import { useHouseholdChange } from "./householdDetails";
import { MoveDialog } from "./MoveDialog";
import { RenameDialog } from "./RenameDialog";

const RENAME = "rename-computer";
const MOVE = "move-computer";

export function HomeComputer({ householdId, details, isOwner }: CardProps) {
  const { change } = useHouseholdChange(householdId);
  const [open, setOpen] = useState<"rename" | "move" | null>(null);
  const close = () => setOpen(null);
  const { server, move } = details.household ?? {};
  if (!server) return null;
  const { label, state, lastSeenAt, version } = server;
  const isOnline = state === ServerState.ONLINE;
  return (
    <Card title="Home computer" text="Your household’s records are kept on it.">
      <div className="person">
        <span className="computer-icon">
          <Icon name="server" size={18} />
        </span>
        <div className="person-text">
          <strong>{label}</strong>
          <span>
            {isOnline || !lastSeenAt
              ? `MoneyMap Server ${version}`
              : `Last seen ${ago(timestampDate(lastSeenAt))}`}
          </span>
        </div>
        <div className="person-actions">
          <span className={`badge ${isOnline ? "badge-role-owner" : "badge-warning"}`}>
            {isOnline ? "Online" : "Offline"}
          </span>
          {isOwner && (
            <button
              type="button"
              id={RENAME}
              className="btn btn-secondary btn-sm"
              onClick={() => setOpen("rename")}
            >
              Rename
            </button>
          )}
          {isOwner && !move && (
            <button
              type="button"
              id={MOVE}
              className="btn btn-secondary btn-sm"
              onClick={() => setOpen("move")}
            >
              Move
            </button>
          )}
        </div>
      </div>
      {move && (
        <Moving
          move={move}
          oldComputer={label}
          onCancel={
            isOwner
              ? () =>
                  change({
                    save: () => households.cancelServerMove({ householdId }),
                    done: "The move was cancelled.",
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
          returnFocus={() => document.getElementById(MOVE)}
        />
      )}
      {open === "rename" && (
        <RenameDialog
          title="Rename computer"
          label="Name for that computer"
          name={label}
          onSave={(serverLabel) =>
            change({ save: () => households.updateHousehold({ householdId, serverLabel }) })
          }
          onClose={close}
          returnFocus={() => document.getElementById(RENAME)}
        />
      )}
    </Card>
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
