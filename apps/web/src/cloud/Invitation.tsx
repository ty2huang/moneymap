import { Code } from "@connectrpc/connect";
import { codeOf, kept, PATIENT_RETRIES } from "@moneymap/client/cloud/calls";
import type { User } from "@moneymap/contract/cloud";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { toast } from "../ui/toast";
import { households } from "./api";
import { OnboardLayout } from "./Onboarding";
import { Step } from "./Step";

const FINAL = [Code.NotFound, Code.ResourceExhausted];

interface Props {
  user: User;
  code: string;
  // For a code that was typed here.
  onCorrect?: (() => void) | undefined;
  onClose: () => void;
}

export function Invitation({ user, code, onCorrect, onClose }: Props) {
  const queries = useQueryClient();
  const invite = useQuery({
    queryKey: ["invite", code],
    queryFn: ({ signal }) => households.checkInviteCode({ inviteCode: code }, { signal }),
    ...kept,
    retry: (_, error) => !FINAL.includes(codeOf(error)),
  });
  const name = invite.data?.householdName;
  const closeUpdated = async () => {
    await queries.invalidateQueries({ queryKey: ["me"] });
    onClose();
  };
  const ask = useMutation({
    mutationFn: () => households.askToJoin({ inviteCode: code }),
    async onError(error) {
      const problem = codeOf(error);
      if (problem === Code.AlreadyExists) {
        toast(`You’re already in ${name}.`, "info");
        await closeUpdated();
      } else if (FINAL.includes(problem)) void invite.refetch();
      else toast("That couldn’t be sent. Check your connection and try again.", "error");
    },
    async onSuccess() {
      toast(`You’ve asked to join ${name}. An owner has to let you in.`);
      await closeUpdated();
    },
  });
  const problem = invite.error && codeOf(invite.error);

  const later = (
    <button type="button" className="btn btn-ghost btn-lg btn-block" onClick={onClose}>
      {name === undefined ? "Continue to MoneyMap" : "Not now"}
    </button>
  );
  let content: ReactNode;
  if (problem === Code.ResourceExhausted) {
    content = (
      <Step
        key="limited"
        icon="users"
        title="That’s too many tries"
        text="Wait a minute, then try again."
      >
        <div className="step-actions">
          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            onClick={() => void invite.refetch()}
          >
            Try again
          </button>
          {later}
        </div>
      </Step>
    );
  } else if (problem) {
    content = (
      <Step
        key="wrong"
        icon="users"
        title="This invite doesn’t work"
        text="It may have been replaced by a new one. Ask an owner of the household for its link."
      >
        <div className="step-actions">
          {onCorrect && (
            <button type="button" className="btn btn-primary btn-lg btn-block" onClick={onCorrect}>
              Check the code
            </button>
          )}
          {later}
        </div>
      </Step>
    );
  } else if (name === undefined) {
    const isLate = invite.failureCount >= PATIENT_RETRIES;
    content = (
      <Step
        key="opening"
        icon="users"
        title={isLate ? "Can’t reach MoneyMap. Still trying…" : "Opening your invite…"}
        isWorking
      >
        {later}
      </Step>
    );
  } else {
    content = (
      <Step
        key="join"
        icon="users"
        title={`Join ${name}?`}
        text={`Its owners see your name and ${user.email}, and one of them has to let you in.`}
      >
        <div className="step-actions">
          <button
            type="button"
            className="btn btn-primary btn-lg btn-block"
            disabled={ask.isPending || ask.isSuccess}
            onClick={() => ask.mutate()}
          >
            Ask to join
          </button>
          {later}
        </div>
      </Step>
    );
  }
  return <OnboardLayout user={user}>{content}</OnboardLayout>;
}
