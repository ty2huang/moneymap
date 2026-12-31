import { householdKey } from "@moneymap/client/cloud/household";
import type { HouseholdDetails } from "@moneymap/client/cloud/members";
import {
  approve,
  MOVE_CODE_LENGTH,
  moveText,
  seeCodeText,
  startCopying,
} from "@moneymap/client/cloud/moving";
import { MoveState, type ServerMove } from "@moneymap/contract/cloud";
import { useMutation } from "@tanstack/react-query";
import { useState } from "react";
import { queries } from "../device/queries";
import { Button, ButtonRow } from "../ui/Button";
import { CodeField } from "../ui/CodeField";
import { Sheet, SheetBody } from "../ui/Sheet";
import { Txt } from "../ui/Txt";
import { colors } from "../ui/theme";
import { accessTokens } from "./api";
import { knownServers } from "./knownServers";
import { untilSignedOut } from "./session";
import { useLinked } from "./useDevices";

interface Props {
  householdId: string;
  move: ServerMove;
  oldComputer: string;
  onClose: () => void;
}

// For an owner, who shows the old computer with this which one the household moves to. Only show it for the move that
// moveToApprove gives, which is also how it closes once that's approved. Nothing can be sent while the move is interrupted.
export function ApproveMoveSheet({ householdId, move, oldComputer, onClose }: Props) {
  const { linked } = useLinked();
  const queryKey = householdKey(householdId);
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string>();
  const send = useMutation({
    mutationFn: () =>
      approve(
        { householdId, device: linked, accessTokens, servers: knownServers },
        { move, oldComputer, code },
      ),
    onMutate: untilSignedOut,
    async onSuccess(whyNot, _, isSignedIn) {
      if (!isSignedIn()) return;
      if (whyNot) {
        setProblem(whyNot.text);
        if (whyNot.isWrongCode) setCode("");
        void queries.invalidateQueries({ queryKey });
        return;
      }
      // An answer from before it was approved would undo this.
      await queries.cancelQueries({ queryKey });
      queries.setQueryData<HouseholdDetails>(queryKey, (now) => now && startCopying(now, move.id));
    },
  });
  const isWaiting = move.state === MoveState.NOT_APPROVED;
  const canSend = isWaiting && !send.isPending;
  const submit = () => {
    if (!canSend) return;
    if (code.length !== MOVE_CODE_LENGTH) {
      setProblem(`Enter the ${MOVE_CODE_LENGTH} characters that it shows.`);
      return;
    }
    setProblem(undefined);
    send.mutate();
  };
  return (
    <Sheet title={`Move to ${move.serverLabel}`} isBusy={send.isPending} onClose={onClose}>
      <SheetBody>
        <Txt color={colors.text2} accessibilityLiveRegion="polite">
          {isWaiting ? seeCodeText(move) : moveText(move, oldComputer)}
        </Txt>
        <CodeField
          label="Enter the code it shows"
          length={MOVE_CODE_LENGTH}
          value={code}
          error={problem}
          isReadOnly={send.isPending}
          onChange={(typed) => {
            setCode(typed);
            setProblem(undefined);
          }}
          onSubmit={submit}
        />
        <ButtonRow>
          <Button
            label={send.isPending ? "Checking…" : "Copy the records"}
            isDisabled={!canSend}
            onPress={submit}
          />
        </ButtonRow>
      </SheetBody>
    </Sheet>
  );
}
