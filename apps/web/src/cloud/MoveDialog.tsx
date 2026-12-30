import { householdKey } from "@moneymap/client/cloud/household";
import { whyNotMoved } from "@moneymap/client/cloud/moving";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog } from "../ui/Dialog";
import { Icon } from "../ui/Icon";
import { toast } from "../ui/toast";
import { households } from "./api";
import { PairingFields, usePairing } from "./pairing";

interface Props {
  householdId: string;
  oldComputer: string;
  isOldOnline: boolean;
  onClose: () => void;
}

export function MoveDialog(props: Props) {
  const { householdId, oldComputer, isOldOnline, onClose } = props;
  const queries = useQueryClient();
  const pairing = usePairing();
  const [isOldLost, setIsOldLost] = useState(false);
  const withoutRecords = !isOldOnline && isOldLost;
  const move = useMutation({
    mutationFn: () => households.moveServer({ householdId, ...pairing.request, withoutRecords }),
    onSuccess: onClose,
    onError(error) {
      if (pairing.explain(error)) return;
      toast(whyNotMoved(error, oldComputer), "error");
    },
    onSettled() {
      // Not returned, because the dialog would stay busy for as long as the cloud can't be reached.
      void queries.invalidateQueries({ queryKey: householdKey(householdId) });
    },
  });
  const canMove = isOldOnline || isOldLost;
  return (
    <Dialog
      title="Move to another computer"
      description={
        isOldOnline
          ? `The records are copied across from ${oldComputer}.`
          : `${oldComputer} is offline. Turn it on so that its records can be copied.`
      }
      size="sm"
      submitLabel={canMove ? (move.isPending ? "Starting…" : "Move") : undefined}
      isBusy={move.isPending}
      isWaiting={pairing.isLooking}
      isDanger={withoutRecords}
      onSubmit={() => {
        if (canMove && pairing.isComplete()) move.mutate();
      }}
      onClose={onClose}
    >
      <div className="form-stack">
        {isOldOnline ? (
          <div className="note-row">
            <Icon name="info" size={16} />
            <span>
              {oldComputer} has to stay on. Nobody can use MoneyMap in this household until the
              records are copied, usually within a few minutes.
            </span>
          </div>
        ) : (
          <label className="check">
            <input
              type="checkbox"
              checked={isOldLost}
              onChange={(e) => setIsOldLost(e.target.checked)}
            />
            <span>
              That computer is lost or broken. Start without its records, and restore a backup on
              the new computer afterwards.
            </span>
          </label>
        )}
        {canMove && (
          <>
            <p>
              {isOldOnline && "Your backup history won’t move. "}
              Save the new computer’s recovery key after the move. To restore an older backup,
              you’ll need the file and its original key.
            </p>
            <PairingFields pairing={pairing} isBusy={move.isPending} />
          </>
        )}
      </div>
    </Dialog>
  );
}
