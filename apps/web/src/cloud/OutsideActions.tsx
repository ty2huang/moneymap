import type { Household } from "@moneymap/contract/cloud";
import { useState } from "react";
import { useHousehold } from "../app/household";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { SignOut } from "./SignOut";

interface Props {
  // The computer that the household is moving to, if it is.
  movingTo?: string | undefined;
  // Which the person can open instead.
  others: Household[];
  onOpen: (householdId: string) => void;
  onManage: () => void;
}

// What the person can do while the household can't be shown.
export function OutsideActions({ movingTo, others, onOpen, onManage }: Props) {
  const { client } = useHousehold();
  const [losing, setLosing] = useState<{ edits: number; action: () => void } | null>(null);
  // It may never connect again, so waiting until they're saved isn't an option here.
  const askFirst = (action: () => void) => () => {
    const { unsaved } = client.store.getState();
    if (unsaved) setLosing({ edits: unsaved, action });
    else action();
  };
  return (
    <div className="outside-actions">
      {movingTo && (
        <p className="outside-note">
          Its records are moving to {movingTo}. This page opens once that’s done.
        </p>
      )}
      {others.map(({ id, name }) => (
        <button
          key={id}
          type="button"
          className="btn btn-ghost btn-sm"
          onClick={askFirst(() => onOpen(id))}
        >
          Open {name}
        </button>
      ))}
      <button type="button" className="btn btn-ghost btn-sm" onClick={askFirst(onManage)}>
        <Icon name="users" size={16} /> Manage household
      </button>
      <SignOut />
      {losing && (
        <Dialog
          title="Leave without saving?"
          size="sm"
          submitLabel="Leave without saving"
          isDanger
          onSubmit={losing.action}
          onClose={() => setLosing(null)}
        >
          <p className="confirm-text">
            {losing.edits === 1 ? "A change hasn’t" : `${losing.edits} changes haven’t`} reached
            your home server yet, and would be lost.
          </p>
        </Dialog>
      )}
    </div>
  );
}
