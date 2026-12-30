import { MAX_NAME } from "@moneymap/client/cloud/calls";
import { householdKey } from "@moneymap/client/cloud/household";
import { type HouseholdDetails, withPeople } from "@moneymap/client/cloud/members";
import { PAIRING_CODE_LENGTH, whyNotMoved } from "@moneymap/client/cloud/moving";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { DOWNLOAD_PAGE } from "../device/build";
import { queries } from "../device/queries";
import { Button, ButtonRow } from "../ui/Button";
import { Card } from "../ui/Card";
import { CodeField } from "../ui/CodeField";
import { InputField } from "../ui/Field";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Toggle } from "../ui/Toggle";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { toast } from "../ui/toast";
import { households } from "./api";
import { usePairing } from "./pairing";
import { untilSignedOut } from "./session";

interface Props {
  householdId: string;
  oldComputer: string;
  isOldOnline: boolean;
  onClose: () => void;
}

export function MoveSheet({ householdId, oldComputer, isOldOnline, onClose }: Props) {
  const queryKey = householdKey(householdId);
  const pairing = usePairing();
  const [isOldLost, setIsOldLost] = useState(false);
  const withoutRecords = !isOldOnline && isOldLost;
  const canMove = isOldOnline || isOldLost;
  const move = useMutation({
    mutationFn: () => households.moveServer({ householdId, ...pairing.request, withoutRecords }),
    onMutate: untilSignedOut,
    async onSuccess({ household }, _, isSignedIn) {
      if (!isSignedIn() || !household) return;
      // An answer from before it started would undo this.
      await queries.cancelQueries({ queryKey });
      queries.setQueryData<HouseholdDetails>(
        queryKey,
        (now) => now && withPeople({ ...now, household }),
      );
    },
    onError(error, _, isSignedIn) {
      // Only the answer was lost.
      if (queries.getQueryData<HouseholdDetails>(queryKey)?.household?.move) return;
      if (!isSignedIn?.() || pairing.explain(error)) return;
      toast(whyNotMoved(error, oldComputer), "bad");
    },
    onSettled(_, _error, _nothing, isSignedIn) {
      // Not returned, because this would stay busy for as long as the cloud can't be reached.
      if (isSignedIn?.()) void queries.invalidateQueries({ queryKey });
    },
  });
  const submit = () => {
    if (move.isPending || pairing.isLooking || !pairing.isComplete()) return;
    move.mutate(undefined, { onSuccess: onClose });
  };
  return (
    <Sheet title="Move to another computer" isBusy={move.isPending} onClose={onClose}>
      <SheetBody>
        <Txt color={colors.text2}>
          {isOldOnline
            ? `The records are copied across from ${oldComputer}, which has to stay on. Nobody can use them until that’s done, usually within a few minutes.`
            : `${oldComputer} is offline. Turn it on so that its records can be copied.`}
        </Txt>
        {!isOldOnline && (
          <Card>
            <Toggle
              label="That computer is lost or broken"
              text="Start without its records, and restore a backup on the new computer afterwards."
              isOn={isOldLost}
              isDisabled={move.isPending}
              onChange={setIsOldLost}
            />
          </Card>
        )}
        {canMove && (
          <>
            <Txt color={colors.text2}>
              {isOldOnline && "Your backup history won’t move. "}
              Save the new computer’s recovery key after the move. To restore an older backup,
              you’ll need the file and its original key.
            </Txt>
            <Card isPadded>
              <Txt look="strong">Choose a computer that’s always on</Txt>
              <Txt look="label">
                It should never leave your home Wi-Fi. Install MoneyMap Server on it from{" "}
                <Txt look="label" selectable style={{ fontWeight: "600" }}>
                  {DOWNLOAD_PAGE}
                </Txt>
                .
              </Txt>
            </Card>
            <CodeField
              label="Enter the code it shows"
              length={PAIRING_CODE_LENGTH}
              value={pairing.code}
              error={pairing.problems.code}
              isReadOnly={move.isPending}
              onChange={pairing.typeCode}
              onSubmit={submit}
            />
            {pairing.isLooking && <Txt look="small">Looking for the computer…</Txt>}
            {pairing.isFound && (
              <InputField
                label="Computer name"
                hint="Only used in MoneyMap."
                autoComplete="off"
                maxLength={MAX_NAME}
                readOnly={move.isPending}
                error={pairing.problems.name}
                value={pairing.name}
                onChange={pairing.typeName}
              />
            )}
            <ButtonRow>
              <Button
                label={move.isPending ? "Starting…" : "Move"}
                look={withoutRecords ? "danger" : "primary"}
                isDisabled={move.isPending || pairing.isLooking}
                onPress={submit}
              />
            </ButtonRow>
          </>
        )}
      </SheetBody>
    </Sheet>
  );
}
