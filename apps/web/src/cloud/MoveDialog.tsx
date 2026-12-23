import { Code } from "@connectrpc/connect";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Dialog } from "../ui/Dialog";
import { toast } from "../ui/toast";
import { codeOf, households } from "./api";
import { householdKey } from "./householdDetails";
import { PairingFields, PairingSteps, usePairing } from "./pairing";

interface Props {
  householdId: string;
  oldComputer: string;
  isOldOnline: boolean;
  onClose: () => void;
  returnFocus: () => HTMLElement | null;
}

const problemOf = (code: Code | undefined, oldComputer: string) =>
  code === Code.FailedPrecondition
    ? `The records can’t be copied from ${oldComputer} now. Check that it’s on and has the newest MoneyMap Server.`
    : code === Code.Unimplemented
      ? "The new computer has an older MoneyMap Server. Install the newest one on it, then try again."
      : "The move couldn’t be started. Check your connection and try again.";

export function MoveDialog(props: Props) {
  const { householdId, oldComputer, isOldOnline, onClose, returnFocus } = props;
  const queries = useQueryClient();
  const pairing = usePairing();
  const [isOldLost, setIsOldLost] = useState(false);
  const withoutRecords = !isOldOnline && isOldLost;
  const move = useMutation({
    mutationFn: () => households.moveServer({ householdId, ...pairing.request, withoutRecords }),
    onSuccess: onClose,
    onError(error) {
      if (pairing.explain(error)) return;
      toast(problemOf(codeOf(error), oldComputer), "error");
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
      submitLabel={canMove ? (move.isPending ? "Starting…" : "Move") : undefined}
      isBusy={move.isPending}
      isDanger={withoutRecords}
      onSubmit={() => {
        if (canMove && pairing.isComplete()) move.mutate();
      }}
      onClose={onClose}
      returnFocus={returnFocus}
    >
      <div className="form-stack">
        {isOldOnline ? (
          <p className="confirm-text">
            The new computer copies the records from {oldComputer}, which has to stay on. Nobody can
            use MoneyMap in this household until that’s done, usually within a few minutes.
          </p>
        ) : (
          <>
            <p className="confirm-text">
              {oldComputer} is offline. Turn it on so that its records can be copied.
            </p>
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
          </>
        )}
        {canMove && (
          <>
            <div className="pairing-steps">
              <strong>On the new computer</strong>
              <p>
                <PairingSteps />
              </p>
            </div>
            <PairingFields pairing={pairing} />
          </>
        )}
      </div>
    </Dialog>
  );
}
