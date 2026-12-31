import { householdKey } from "@moneymap/client/cloud/household";
import type { HouseholdDetails } from "@moneymap/client/cloud/members";
import { approve, MOVE_CODE_LENGTH, startCopying } from "@moneymap/client/cloud/moving";
import { MoveState, type ServerMove } from "@moneymap/contract/cloud";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { type SubmitEvent, useState } from "react";
import { Field } from "../ui/Dialog";
import { focusIfLost } from "../ui/focus";
import { accessTokens } from "./api";
import { CodeInput } from "./CodeInput";
import { knownServers } from "./knownServers";
import { useLinked } from "./useDevices";

interface Props {
  householdId: string;
  move: ServerMove;
  oldComputer: string;
}

// For an owner, who shows the old computer with this which one the household moves to. Nothing can be sent while the move is
// interrupted.
export function ApproveMove({ householdId, move, oldComputer }: Props) {
  const { linked } = useLinked();
  const queries = useQueryClient();
  const queryKey = householdKey(householdId);
  const [code, setCode] = useState("");
  const [problem, setProblem] = useState<string>();
  const send = useMutation({
    mutationFn: () =>
      approve(
        { householdId, device: linked, accessTokens, servers: knownServers },
        { move, oldComputer, code },
      ),
    async onSuccess(whyNot) {
      if (whyNot) {
        setProblem(whyNot.text);
        void queries.invalidateQueries({ queryKey });
        return;
      }
      // An answer from before it was approved would undo this.
      await queries.cancelQueries({ queryKey });
      queries.setQueryData<HouseholdDetails>(queryKey, (now) => now && startCopying(now, move.id));
    },
  });
  const canSend = move.state === MoveState.NOT_APPROVED && !send.isPending;
  const submit = (e: SubmitEvent) => {
    e.preventDefault();
    if (!canSend) return;
    if (code.length !== MOVE_CODE_LENGTH) {
      setProblem(`Enter the ${MOVE_CODE_LENGTH} characters that it shows.`);
      return;
    }
    setProblem(undefined);
    send.mutate();
  };
  return (
    <form className="approve-move" noValidate onSubmit={submit}>
      <Field label="Enter the code it shows" error={problem} isAnnounced>
        {(field) => (
          <CodeInput
            {...field}
            inputRef={focusIfLost}
            length={MOVE_CODE_LENGTH}
            value={code}
            isFound={false}
            isWrong={code.length === MOVE_CODE_LENGTH && problem !== undefined}
            isReadOnly={send.isPending}
            onType={(next) => {
              setCode(next);
              setProblem(undefined);
            }}
          />
        )}
      </Field>
      <button type="submit" className="btn btn-primary" disabled={!canSend}>
        {send.isPending ? "Checking…" : "Copy the records"}
      </button>
    </form>
  );
}
