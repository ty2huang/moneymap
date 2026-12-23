import { timestampDate } from "@bufbuild/protobuf/wkt";
import { ServerState } from "@moneymap/contract/cloud";
import { useState } from "react";
import { ago } from "../lib/dates";
import { Icon } from "../ui/Icon";
import { households } from "./api";
import { Card, type CardProps } from "./Card";
import { useHouseholdChange } from "./householdDetails";
import { RenameDialog } from "./RenameDialog";

const RENAME = "rename-computer";

export function HomeComputer({ householdId, details, isOwner }: CardProps) {
  const { change } = useHouseholdChange(householdId);
  const [isRenaming, setIsRenaming] = useState(false);
  const server = details.household?.server;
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
              onClick={() => setIsRenaming(true)}
            >
              Rename
            </button>
          )}
        </div>
      </div>
      {isRenaming && (
        <RenameDialog
          title="Rename computer"
          label="Name for that computer"
          name={label}
          onSave={(serverLabel) =>
            change({ save: () => households.updateHousehold({ householdId, serverLabel }) })
          }
          onClose={() => setIsRenaming(false)}
          returnFocus={() => document.getElementById(RENAME)}
        />
      )}
    </Card>
  );
}
